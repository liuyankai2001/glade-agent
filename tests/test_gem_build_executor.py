"""从项目根目录运行 python -B -m unittest discover -s tests -p test_gem_build_executor.py。"""

import asyncio
import gzip
import hashlib
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import create_autospec, patch

from src.executors import gem_build_executor
from src.executors.gem_build_executor import GemBuildExecutor
from src.executors.schemas import ExecutionArtifact, ExecutionResult, GemBuildInput
from src.gateways.bactabolize_gateway import BactabolizeBuildResult, BactabolizeGateway
from src.gateways.minio_gateway import MinioGateway


class GemBuildExecutorTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.storage = create_autospec(MinioGateway, instance=True)
        self.gateway = create_autospec(BactabolizeGateway, instance=True)
        self.executor = GemBuildExecutor(self.storage, self.gateway)
        self.storage.download_file.side_effect = self.download
        self.gateway.build.side_effect = self.build
        self.output = b'{"id":"draft"}\n'
        self.workdirs = set()

    async def download(self, object_name, file_path):
        file_path.write_bytes(object_name.encode())
        return file_path

    async def build(self, server_id, *, reference_model_file, reference_genome_file,
                    target_genome_file, output_dir, parameters):
        self.assertEqual(reference_model_file.read_bytes(), b"model")
        self.assertEqual(reference_genome_file.read_bytes(), b"ref")
        self.assertEqual(target_genome_file.read_bytes(), b"target")
        self.workdirs.add(output_dir.parent)
        archive = output_dir / "draft_model.json.gz"
        archive.write_bytes(gzip.compress(self.output))
        return BactabolizeBuildResult(archive, 0)

    def tearDown(self):
        self.assertFalse(any(path.exists() for path in self.workdirs))

    async def test_system_mapping_wins_and_original_parameters_are_unchanged(self):
        params = {"min_coverage": 45, "spontaneous_gene_mapping": {"x": "override"}}
        payload = GemBuildInput("model", "ref", "target", params)
        result = await self.executor.execute(1, payload, "server-a")

        sent = self.gateway.build.await_args.kwargs["parameters"]
        self.assertEqual(sent["spontaneous_gene_mapping"]["s0001"], "KPN_SPONT")
        self.assertNotIn("x", sent["spontaneous_gene_mapping"])
        self.assertEqual(sent["min_coverage"], 45)
        self.assertEqual(params, {"min_coverage": 45, "spontaneous_gene_mapping": {"x": "override"}})
        sha = hashlib.sha256(self.output).hexdigest()
        key = f"objects/{sha[:2]}/{sha}"
        artifact = ExecutionArtifact(
            "gem_model", "draft_model.json", key, sha, len(self.output), "application/json"
        )
        self.assertEqual(result, ExecutionResult([artifact], {"exit_code": 0}))
        self.storage.upload_if_absent.assert_awaited_once()
        self.assertEqual(self.storage.upload_if_absent.await_args.kwargs["object_name"], key)

    async def test_full_mapping_is_reloaded_per_task_without_shared_state(self):
        payload = GemBuildInput("model", "ref", "target")
        with tempfile.TemporaryDirectory() as folder:
            config = Path(folder) / "mapping.json"
            with patch.object(gem_build_executor, "MAPPING_PATH", config):
                mapping = {"a": "dest", "b": "dest"}
                config.write_text(json.dumps(mapping), encoding="utf-8")
                await asyncio.gather(
                    self.executor.execute(2, payload, "server-a"),
                    self.executor.execute(3, payload, "server-b"),
                )
                config.write_text("{}", encoding="utf-8")
                await self.executor.execute(4, payload, "server-a")

        calls = self.gateway.build.await_args_list
        sent = [call.kwargs["parameters"] for call in calls]
        self.assertEqual(sent[0], {"spontaneous_gene_mapping": mapping})
        self.assertEqual(sent[0], sent[1])
        self.assertIsNot(sent[0]["spontaneous_gene_mapping"], sent[1]["spontaneous_gene_mapping"])
        self.assertEqual(sent[2], {"spontaneous_gene_mapping": {}})
        self.assertIsNone(payload.parameters)
        self.assertEqual(len(self.workdirs), 3)
