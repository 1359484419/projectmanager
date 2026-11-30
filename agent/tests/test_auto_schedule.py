"""自动排期配套：「下一个迭代」跳过过期未启动的计划迭代；close_sprint 缺省移到下一个迭代；/health 探的是真实对话。"""
from datetime import date, timedelta
from types import SimpleNamespace

import httpx
import openai
import pytest

import app.harness.tool_guard as tg
from app.llm import OpenAILLM
from app.mcp.tools import _pick_sprint
from app.tools import catalog
from app.tools._resolve import next_planned

TODAY = date(2026, 11, 30)


def _s(i: int, status: str, start: date, days: int = 13) -> dict:
    return {"id": i, "name": f"迭代 {i}", "status": status,
            "startDate": start.isoformat(), "endDate": (start + timedelta(days=days)).isoformat()}


def test_next_planned_skips_stale_but_falls_back():
    stale = _s(3, "PLANNED", date(2026, 8, 5))
    soon, later = _s(13, "PLANNED", date(2026, 12, 9)), _s(14, "PLANNED", date(2026, 12, 23))
    active = _s(12, "ACTIVE", date(2026, 11, 25))
    assert next_planned([stale, later, active, soon], TODAY)["id"] == 13
    assert next_planned([stale, active], TODAY)["id"] == 3      # 只有过期的时仍能按名字之外的方式引用到
    assert next_planned([active], TODAY) is None


def test_mcp_next_uses_same_rule():
    far = date.today() + timedelta(days=30)
    assert _pick_sprint([_s(3, "PLANNED", date(2020, 1, 1)), _s(9, "PLANNED", far)], "next")["id"] == 9


def test_close_sprint_defaults_to_next():
    catalog.load_all()
    p = tg.REGISTRY["close_sprint"].params()
    assert p.unfinished == "next"
    text = tg.REGISTRY["close_sprint"].summarize(p, {"name": "迭代 12", "targetSprintName": "迭代 13"})
    assert "迭代 12" in text and "移到 迭代 13" in text
    assert "移到 下一个迭代" in tg.REGISTRY["close_sprint"].summarize(p, {"name": "迭代 12"})


def _llm() -> OpenAILLM:
    return OpenAILLM(SimpleNamespace(llm_base_url="https://llm.invalid/v1", llm_api_key="k", llm_model="deepseek-chat",
                                     llm_trust_env=False, run_timeout_seconds=5, llm_max_retries=0, llm_stream=True,
                                     llm_ping_timeout_seconds=1))


class _Completions:
    """替身：记录入参，按需抛错（不发真实请求）。"""

    def __init__(self, exc: Exception | None = None):
        self.exc, self.kwargs = exc, None

    async def create(self, **kwargs):
        self.kwargs = kwargs
        if self.exc:
            raise self.exc


def _stub(llm: OpenAILLM, comp: _Completions) -> None:
    fake = SimpleNamespace(chat=SimpleNamespace(completions=comp))
    llm._client = SimpleNamespace(with_options=lambda **_: fake)


async def test_ping_sends_minimal_chat_with_configured_model():
    llm, comp = _llm(), _Completions()
    _stub(llm, comp)
    await llm.ping()
    assert comp.kwargs["model"] == "deepseek-chat" and comp.kwargs["max_tokens"] == 1


@pytest.mark.parametrize("status", [404, 503])
async def test_ping_fails_when_model_unavailable(status):
    """2026-11-30 线上事故：网关下架模型后 /models 仍是 200，对话 503 model_not_found，/health 却一直 ok。"""
    resp = httpx.Response(status, request=httpx.Request("POST", "https://llm.invalid/v1/chat/completions"))
    llm = _llm()
    _stub(llm, _Completions(openai.APIStatusError("No available channel", response=resp, body=None)))
    with pytest.raises(openai.APIStatusError):
        await llm.ping()
