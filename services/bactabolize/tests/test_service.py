"""从项目根目录运行 python -m unittest discover -s services/bactabolize/tests。"""

import asyncio
import gzip
import json
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import patch

import httpx

from services.bactabolize import main

FILES = {
    "reference_model_file": ("model.json", b'{"id": "original"}\n'),
    "reference_genome_file": ("reference.gbff", b"reference"),
    "target_genome_file": ("target.gbff", b"target"),
}

# 仅替代外部计算程序，真实执行进程、文件读写和 HTTP 传输。
PROGRAM = """
import json, os, sys, time
from pathlib import Path

marker = Path(sys.argv[1])
mode = sys.argv[2]
args = sys.argv[3:]
def value(name):
    return args[args.index(name) + 1]

model = Path(value('--ref_model_fp')).read_bytes()
assert Path(value('--ref_genbank_fp')).read_bytes() == b'reference'
assert Path(value('--assembly_fp')).read_bytes() == b'target'
marker.write_text(json.dumps([str(Path.cwd()), args]))
if mode == 'isolation':
    assert Path(os.environ['XDG_CACHE_HOME']).is_relative_to(Path.cwd())
    assert Path(os.environ['TMPDIR']).is_relative_to(Path.cwd())
if mode == 'wait':
    while not marker.with_suffix('.done').exists():
        time.sleep(0.02)
if mode != 'missing':
    Path(value('--output_fp') + '_model.json').write_bytes(model)
sys.exit(int(mode) if mode.isdigit() else 0)
"""


class ServiceTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.marker = Path(folder.name) / "started"
        self.command = [sys.executable, "-c", PROGRAM, str(self.marker), "0"]
        executable = patch.object(main, "COMMAND", self.command)
        executable.start()
        self.addCleanup(executable.stop)
        self.client = httpx.AsyncClient(
            transport=httpx.ASGITransport(app=main.app), base_url="http://service"
        )

    async def asyncTearDown(self):
        await self.client.aclose()
        if self.marker.exists():
            workdir, _ = json.loads(self.marker.read_text())
            self.assertFalse(Path(workdir).exists(), "请求结束后仍有临时目录")

    async def build(self, files=FILES, **form):
        return await self.client.post("/v1/build", files=files, data=form)

    async def assert_health(self, expected):
        response = await asyncio.wait_for(self.client.get("/health"), 2)
        self.assertEqual(response.status_code, 503 if expected == "unavailable" else 200)
        self.assertEqual(response.json()["status_code"], response.status_code)
        self.assertEqual(response.json()["data"], {"service": "bactabolize", "status": expected})

    def assert_error(self, response, status, code):
        self.assertEqual(response.status_code, status)
        self.assertEqual(response.json()["status_code"], status)
        self.assertEqual(response.json()["data"]["error_code"], code)

    async def wait_started(self):
        for _ in range(250):
            if self.marker.exists():
                return
            await asyncio.sleep(0.02)
        self.fail("计算进程没有启动")

    async def test_health_and_missing_executable(self):
        await self.assert_health("idle")
        self.command[0] = "missing-bactabolize-executable"
        await self.assert_health("unavailable")
        self.assert_error(await self.build(), 503, "SERVICE_UNAVAILABLE")

    async def test_download_preserves_original_bytes_and_official_defaults(self):
        response = await self.build()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["content-type"], "application/gzip")
        self.assertIn("draft_model.json.gz", response.headers["content-disposition"])
        self.assertEqual(response.headers["x-bactabolize-exit-code"], "0")
        self.assertNotIn("x-bactabolize-version", response.headers)
        self.assertEqual(gzip.decompress(response.content), FILES["reference_model_file"][1])
        _, args = json.loads(self.marker.read_text())
        self.assertEqual(len(args), 8)  # 只有三个输入路径和一个输出前缀
        await self.assert_health("idle")

    async def test_optional_parameters_and_exit_101(self):
        self.command[-1] = "101"
        response = await self.build(parameters='{"no_reannotation":true,"min_coverage":45}')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["x-bactabolize-exit-code"], "101")
        self.assertEqual(gzip.decompress(response.content), FILES["reference_model_file"][1])
        _, args = json.loads(self.marker.read_text())
        self.assertIn("--no_reannotation", args)
        self.assertIn("--min_coverage=45.0", args)

    async def build_with_mapping(self, model, mapping, **options):
        files = {**FILES, "reference_model_file": ("model.json", model)}
        parameters = {**options, "spontaneous_gene_mapping": mapping}
        return await self.build(files, parameters=json.dumps(parameters))

    async def test_mapping_updates_only_matching_ids_and_rule_tokens(self):
        model = {
            "genes": [
                {"id": "s0001", "notes": {"original_bigg_ids": ["s0001"]}},
                {"id": "s0001.2"}, {"id": "x-s0001"}, {"id": "s00010"},
                {"id": "a+b"},
            ],
            "reactions": [
                {"id": "s0001", "gene_reaction_rule": "(s0001 or a+b) and s0001"},
                {"gene_reaction_rule": "s0001.2 or x-s0001 or s00010"},
                {"gene_reaction_rule": ""},
            ],
            "notes": "s0001",
        }
        response = await self.build_with_mapping(
            json.dumps(model).encode(),
            {"s0001": "KPN_SPONT", "unused": "KPN_SPONT", "a+b": "other"},
            min_coverage=45,
        )
        self.assertEqual(response.status_code, 200)
        model["genes"][0]["id"] = "KPN_SPONT"
        model["genes"][4]["id"] = "other"
        model["reactions"][0]["gene_reaction_rule"] = "(KPN_SPONT or other) and KPN_SPONT"
        self.assertEqual(json.loads(gzip.decompress(response.content)), model)
        _, args = json.loads(self.marker.read_text())
        self.assertEqual([arg for arg in args if "=" in arg], ["--min_coverage=45.0"])
        self.assertEqual(len(args), 9)

    async def test_empty_or_unmatched_mapping_preserves_bytes(self):
        original = b'{ "genes": [{"id":"KPN_SPONT"}], "reactions":[] }\r\n'
        for mapping in ({}, {"s0001": "KPN_SPONT"}, {"KPN_SPONT": "KPN_SPONT"}):
            with self.subTest(mapping=mapping):
                response = await self.build_with_mapping(original, mapping)
                self.assertEqual(response.status_code, 200)
                self.assertEqual(gzip.decompress(response.content), original)

    async def test_mapping_conflicts_reject_request_and_release_slot(self):
        for ids in (["a", "dest"], ["a", "b"]):
            with self.subTest(ids=ids):
                model = {"genes": [{"id": key} for key in ids], "reactions": []}
                response = await self.build_with_mapping(
                    json.dumps(model).encode(), {"a": "dest", "b": "dest"}
                )
                self.assert_error(response, 422, "MAPPING_CONFLICT")
                self.assertFalse(self.marker.exists())
                await self.assert_health("idle")

    async def test_invalid_mapping_and_invalid_model_do_not_start_process(self):
        for mapping in ([], {"": "dest"}, {"a": "two ids"}, {"a": 1}, {"and": "id"}):
            with self.subTest(mapping=mapping):
                response = await self.build_with_mapping(b"{}", mapping)
                self.assert_error(response, 422, "INVALID_PARAMETERS")
        response = await self.build_with_mapping(b"invalid JSON", {"a": "dest"})
        self.assert_error(response, 422, "INVALID_INPUT")
        self.assertFalse(self.marker.exists())
        await self.assert_health("idle")

    async def test_cancel_during_preparation_waits_for_worker_and_cleans_directory(self):
        started = asyncio.Event()
        finish = threading.Event()
        loop = asyncio.get_running_loop()

        def prepare(path, mapping):
            loop.call_soon_threadsafe(started.set)
            finish.wait(timeout=5)
            raise OSError("取消时后台处理失败")

        with patch.object(main, "apply_spontaneous_gene_mapping", side_effect=prepare) as mock:
            task = asyncio.create_task(self.build_with_mapping(b"{}", {"a": "b"}))
            try:
                await asyncio.wait_for(started.wait(), timeout=3)
                model_path = mock.call_args.args[0]
                task.cancel()
                await self.assert_health("busy")
                self.assertTrue(model_path.exists())
            finally:
                finish.set()
            with self.assertRaises(asyncio.CancelledError):
                await task

        self.assertFalse(model_path.parent.exists())
        self.assertFalse(self.marker.exists())
        await self.assert_health("idle")

    async def test_runtime_cache_and_temporary_files_are_request_scoped(self):
        self.command[-1] = "isolation"
        response = await self.build()
        self.assertEqual(response.status_code, 200)

    async def test_disconnected_download_cleans_up_and_unlocks(self):
        async def interrupt_download(scope, receive, send):
            async def disconnect(message):
                if message["type"] == "http.response.body":
                    await self.assert_health("busy")
                    raise ConnectionAbortedError
                await send(message)

            await main.app(scope, receive, disconnect)

        transport = httpx.ASGITransport(app=interrupt_download)
        async with httpx.AsyncClient(transport=transport, base_url="http://service") as client:
            with self.assertRaises(ConnectionAbortedError):
                await client.post("/v1/build", files=FILES)
        await self.assert_health("idle")

    async def test_busy_request_is_rejected_without_queuing(self):
        self.command[-1] = "wait"
        first = asyncio.create_task(self.build())
        try:
            await self.wait_started()
            await self.assert_health("busy")
            second = await asyncio.wait_for(self.build(), 2)
            self.assert_error(second, 503, "SERVICE_BUSY")
        finally:
            self.marker.with_suffix(".done").touch()
            response = await asyncio.wait_for(first, 5)
        self.assertEqual(response.status_code, 200)
        await self.assert_health("idle")

    async def test_timeout_releases_slot_and_removes_files(self):
        self.command[-1] = "wait"
        with patch.object(main, "TIMEOUT_SECONDS", 0.5):
            response = await asyncio.wait_for(self.build(), 5)
        self.assert_error(response, 504, "BUILD_TIMEOUT")
        await self.assert_health("idle")

    async def test_cancelled_request_releases_slot(self):
        self.command[-1] = "wait"
        task = asyncio.create_task(self.build())
        await self.wait_started()
        task.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await task
        await self.assert_health("idle")

    async def test_nonzero_exit_does_not_publish_partial_output(self):
        self.command[-1] = "2"
        response = await self.build()
        self.assert_error(response, 500, "BUILD_FAILED")
        self.assertEqual(response.json()["data"]["exit_code"], 2)
        await self.assert_health("idle")

    async def test_missing_output(self):
        self.command[-1] = "missing"
        self.assert_error(await self.build(), 500, "OUTPUT_MISSING")
        await self.assert_health("idle")

    async def test_invalid_parameters_never_start_a_process(self):
        for value in ("[", "[]", '{"output_fp":"bad"}', '{"min_pident":true}',
                      '{"no_reannotation":"false"}', '{"min_coverage":101}'):
            with self.subTest(value=value):
                self.assert_error(await self.build(parameters=value), 422, "INVALID_PARAMETERS")
        self.assertFalse(self.marker.exists())
        await self.assert_health("idle")

    async def test_invalid_files_never_start_a_process(self):
        for files in (
            {"reference_model_file": FILES["reference_model_file"]},
            {**FILES, "target_genome_file": ("bad.txt", b"data")},
            {**FILES, "target_genome_file": ("empty.gbff", b"")},
        ):
            self.assert_error(await self.build(files), 422, "INVALID_INPUT")
        with patch.object(main, "UPLOAD_LIMIT_BYTES", 10):
            self.assert_error(await self.build(), 413, "FILE_TOO_LARGE")
        self.assertFalse(self.marker.exists())
        await self.assert_health("idle")

    async def test_oversized_part_stops_reading_before_next_chunk(self):
        async def chunks():
            yield (b'--example\r\nContent-Disposition: form-data; name="target_genome_file"; '
                   b'filename="target.gbff"\r\n\r\n' + b"x" * 100)
            self.fail("文件超过限制后仍在接收上传内容")

        with patch.object(main, "UPLOAD_LIMIT_BYTES", 32):
            response = await self.client.post(
                "/v1/build", content=chunks(),
                headers={"Content-Type": "multipart/form-data; boundary=example"},
            )
        self.assert_error(response, 413, "FILE_TOO_LARGE")
        await self.assert_health("idle")

    async def test_malformed_upload_returns_json(self):
        response = await self.client.post(
            "/v1/build", content=b"invalid",
            headers={"Content-Type": "multipart/form-data; boundary=example"},
        )
        self.assert_error(response, 422, "INVALID_INPUT")
        await self.assert_health("idle")
