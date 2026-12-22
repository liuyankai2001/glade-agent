"""仅处理本次请求临时目录中的参考模型。"""

import json
import re
from pathlib import Path


# 规则中连字符、点号等可以属于 ID，不能用普通单词边界拆分。
GENE_TOKEN = re.compile(r"[^\s()&|\x00]+")


class MappingConflict(ValueError):
    """多个模型标识会合并到同一目标。"""


def apply_spontaneous_gene_mapping(model_path: Path, mapping: dict[str, str]) -> None:
    """同步更新 genes[].id 和反应规则中的完整标识，未命中时不重写文件。"""
    if not mapping:
        return

    model = json.loads(model_path.read_bytes())
    if not isinstance(model, dict):
        raise ValueError("参考模型必须是 JSON 对象")

    genes = model.get("genes", [])
    existing = {gene["id"] for gene in genes}
    active = {
        src: dst for src, dst in mapping.items()
        if src in existing and src != dst
    }
    if not active:
        return

    # 只检查实际命中的别名，允许字典中多个候选别名指向同一目标。
    targets = set()
    for dest in active.values():
        if dest in existing or dest in targets:
            raise MappingConflict(f"自发反应标识冲突：{dest}")
        targets.add(dest)

    for gene in genes:
        if gene["id"] in active:
            gene["id"] = active[gene["id"]]

    def replace_token(match):
        token = match.group()
        return active.get(token, token)

    for reaction in model.get("reactions", []):
        if "gene_reaction_rule" in reaction:
            reaction["gene_reaction_rule"] = GENE_TOKEN.sub(
                replace_token, reaction["gene_reaction_rule"]
            )

    model_path.write_text(json.dumps(model, ensure_ascii=False), encoding="utf-8")
