
import asyncio
import json
from pathlib import Path
from tempfile import TemporaryDirectory

from src.common.utils.common_utils import decompress_gzip, calculate_file_sha256
from src.executors.schemas import GemBuildInput, ExecutionResult, ExecutionArtifact

from src.gateways.minio_gateway import MinioGateway
from src.gateways.bactabolize_gateway import BactabolizeGateway

MAPPING_PATH = (
    Path(__file__).resolve().parents[2] / "data" / "gem_models" / "spontaneous_gene_mapping.json"
)


class GemBuildExecutor:
    """GEM 模型构建执行器"""

    def __init__(
        self,
        minio_gateway: MinioGateway,
        bactabolize_gateway: BactabolizeGateway,
    ):
        self._minio_gateway = minio_gateway
        self._bactabolize_gateway = bactabolize_gateway

    @staticmethod
    def _load_spontaneous_gene_mapping() -> dict[str, str]:
        return json.loads(MAPPING_PATH.read_text(encoding="utf-8"))

    async def execute(
        self,
        task_id: int,
        payload: GemBuildInput,
        server_id: str,
    ) -> ExecutionResult:
        """执行 GEM 模型构建任务"""
        # 1. 创建本次任务的独立临时工作目录
        with TemporaryDirectory(prefix=f"gem-build-{task_id}-") as tmp:

            work_dir = Path(tmp)

            # 2. 创建输入和输出目录
            input_dir = work_dir / "input"
            output_dir = work_dir / "output"

            input_dir.mkdir()
            output_dir.mkdir()

            # 3. 定义三个输入文件的本地路径
            model_path = input_dir / "reference_model.json"
            reference_path = input_dir / "reference.gbff"
            target_path = input_dir / "target.gbff"

            # 4. 并发下载三个输入文件
            downloads = asyncio.gather(
                self._minio_gateway.download_file(
                    object_name=payload.reference_model_key,
                    file_path=model_path,
                ),
                self._minio_gateway.download_file(
                    object_name=payload.reference_genome_key,
                    file_path=reference_path,
                ),
                self._minio_gateway.download_file(
                    object_name=payload.target_genome_key,
                    file_path=target_path,
                ),
                return_exceptions=True,
            )

            # 5. 等待所有下载任务结束
            try:
                results = await asyncio.shield(downloads)

            except asyncio.CancelledError:
                await downloads
                raise
            # 6. 检查是否存在下载异常
            for result in results:
                if isinstance(result, BaseException):
                    raise result

            # 7. 每次构建读取独立的系统映射，保留调用方的其他计算参数。
            mapping = await asyncio.to_thread(self._load_spontaneous_gene_mapping)
            parameters = {**(payload.parameters or {}), "spontaneous_gene_mapping": mapping}
            build_result = await self._bactabolize_gateway.build(
                server_id=server_id,
                reference_model_file=model_path,
                reference_genome_file=reference_path,
                target_genome_file=target_path,
                output_dir=output_dir,
                parameters=parameters,
            )

            # 8. 解压模型文件
            json_path = output_dir / "draft_model.json"

            decompress_task = asyncio.create_task(
                asyncio.to_thread(
                    decompress_gzip,
                    build_result.archive_path,
                    json_path,
                )
            )

            try:
                await asyncio.shield(decompress_task)

            except asyncio.CancelledError:
                await asyncio.gather(decompress_task, return_exceptions=True)
                raise

            # 9. 获取模型文件的大小和类型
            size_bytes = json_path.stat().st_size
            content_type = "application/json"

            # 10. 计算模型文件的 SHA256
            with json_path.open("rb") as file:

                hash_task = asyncio.create_task(
                    asyncio.to_thread(
                        calculate_file_sha256,
                        file,
                    )
                )

                try:
                    file_sha256 = await asyncio.shield(hash_task)

                except asyncio.CancelledError:
                    await asyncio.gather(hash_task, return_exceptions=True)
                    raise
                # 11. 生成 MinIO 对象存储路径
                object_key = f"objects/{file_sha256[:2]}/{file_sha256}"

                # 12. 上传模型文件，已存在则直接复用
                await self._minio_gateway.upload_if_absent(
                    object_name=object_key,
                    file=file,
                    size=size_bytes,
                    content_type=content_type,
                )

            # 13. 组装模型文件信息
            artifact = ExecutionArtifact(
                role="gem_model",
                filename=json_path.name,
                object_key=object_key,
                sha256=file_sha256,
                size_bytes=size_bytes,
                content_type=content_type,
            )

            # 14. 返回统一执行结果
            return ExecutionResult(
                artifacts=[artifact],
                data={
                    "exit_code": build_result.exit_code,
                },
            )