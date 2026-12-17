class ResourceNotFoundError(Exception):
    """资料不存在或无权访问"""
    pass


class ResourceChangedError(Exception):
    """资料内容已发生变化"""
    pass


class ResourcePreviewError(Exception):
    """资料不支持预览"""
    pass