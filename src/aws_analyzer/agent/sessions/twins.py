"""
Another agent that answers as a given one does, so several can answer at once. AgentAnalyzer keeps the question it's
answering, its guard's counts and its conversation on itself, so two questions never share one: each gets a twin.
"""

from __future__ import annotations

import copy

from ..analyzer import _MODEL_SETTINGS, AgentAnalyzer
from ..toolkits.base import Toolkit
from ..toolkits.mcp_tools import McpToolkit

_ADDED_BY_THE_ANALYZER = frozenset({"files", "investigators", "mcp", "pages", "runbooks", "shell"})
_NOT_SHARED = _ADDED_BY_THE_ANALYZER | {"python"}


def _of_its_own(kit: Toolkit) -> Toolkit:
    """
    The same toolkit, with the same settings, for another agent: it makes an analyzer of its own.
    """
    twin = copy.copy(kit)
    twin.agent = None
    twin._analyzer = None
    return twin


def _same_servers(agent: AgentAnalyzer) -> McpToolkit | bool:
    """
    The agent's MCP servers for its twin, over the same connections, so ten sessions don't start ten copies of each.
    """
    kit = agent.mcp_kit
    if kit is None:
        return False
    return McpToolkit(kit.servers, path=kit.path, problem=kit.problem, hub=kit.hub)


def agent_beside(agent: AgentAnalyzer) -> AgentAnalyzer:
    """
    Another agent with this one's model, settings, notes, budget, toolkits and MCP connections, and a conversation, a
    read-only guard and AWS clients of its own. It keeps no memory or saved chats, and has no Python workspace: those
    are files two agents would write at once. An analyzer the toolkits were given is not passed on, only the settings
    they make one with. _Hint when no model is set up.
    """
    twin = AgentAnalyzer(
        agent.session, region=agent.region, timezone=agent.timezone, regions=agent.regions, notes=agent.notes,
        budget=agent.budget, max_tokens=agent.max_tokens, temperature=agent.temperature,
        toolkits=[_of_its_own(kit) for kit in agent.toolkits if kit.name not in _NOT_SHARED],
        chat_model=agent._chat(), plan=agent.plan, findings=agent.findings, follow_ups=agent.follow_ups,
        verify=agent.verify, runbooks=False, mcp=_same_servers(agent),
        pages=any(kit.name == "pages" for kit in agent.toolkits),
        files=any(kit.name == "files" for kit in agent.toolkits),
        shell=any(kit.name == "shell" for kit in agent.toolkits), interrupt_on=False,
        ask_more=agent.ask_more, subagents=agent.investigator_kit is not None, remember_model=False)
    if agent.runbook_kit is not None:
        twin.toolkits.append(_of_its_own(agent.runbook_kit).bind(twin))
    twin.command_files = agent.command_files
    twin.interrupt_on = agent.interrupt_on
    for setting in _MODEL_SETTINGS:
        setattr(twin, setting, getattr(agent, setting))
    twin._save_pending = False
    twin.prices = dict(agent.prices)
    return twin
