from src.infra.minio_db.minio_client import get_minio_client
from src.common.config.settings import get_settings
from minio import Minio

def main():
    settings = get_settings()
    client:Minio = get_minio_client()
    bucket_name = settings.minio_bucket_name
    if client.bucket_exists(bucket_name):
        print(f"存储桶 {bucket_name} 已存在，无需重复创建。")
        return
    client.make_bucket(bucket_name)
    print(f"存储桶 {bucket_name} 创建成功。")


if __name__ == '__main__':
    main()