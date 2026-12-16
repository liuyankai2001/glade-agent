from  src.gateways.minio_gateway import MinioGateway


class GateWay:

    def __init__(self):
        self.minio_gateway = MinioGateway()