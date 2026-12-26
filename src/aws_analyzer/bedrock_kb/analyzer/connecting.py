"""
BedrockKBAnalyzer's reads about what a knowledge base is connected to: the agents that search it, with their model and
Lambda functions, and what IAM's policy simulator says of the role it runs as.
"""

from __future__ import annotations

from typing import Any, Callable

from botocore.exceptions import BotoCoreError, ClientError

from ..._bedrock.helpers import _model_id
from ..._kit.errors import _error_name
from ..._kit.preflight import JobAccess, _PermissionAsker, job_access

from ..analysis.role import RoleCheck, RoleNeed, decision_of
from ..analysis.sync_access import sync_need, sync_role_needs, sync_role_preflight
from ..models import AgentFunction, AgentLink, AgentLinks, DataSourceInfo, KnowledgeBaseInfo

AGENTS_MOST = 100
_DRAFT = "DRAFT"


class _ConnectionReads(_PermissionAsker):
    """
    BedrockKBAnalyzer's reads about the services around a knowledge base.
    """

    def sync_access(self, info: KnowledgeBaseInfo, source: DataSourceInfo) -> JobAccess:
        """
        Whether a sync of one data source would be allowed from start to end, asked before it starts: whether you may
        start it, and whether the knowledge base's role may read the files, call the model and write to the store.
        """
        needs = sync_role_needs(info, source)
        role = sync_role_preflight(info.role_arn, self.check_role(info.role_arn, needs) if needs else [])
        return job_access(self._my_preflight([sync_need(info, source)]), role)

    def agents(self) -> AgentLinks:
        """
        The region's Bedrock agents (the first AGENTS_MOST) with the knowledge bases attached to each, and for one that
        has any, its model and the Lambda functions it runs. A refused read is an error on what it was for.
        """
        try:
            summaries = self._paginate("list_agents", "agentSummaries")
        except (ClientError, BotoCoreError) as exc:
            return AgentLinks(error=_error_name(exc))
        read = self._map(self._agent_link, summaries[:AGENTS_MOST])
        return AgentLinks(read, unread=max(0, len(summaries) - AGENTS_MOST))

    def _agent_link(self, summary: dict[str, Any]) -> AgentLink:
        agent = AgentLink(
            id=summary["agentId"], name=summary.get("agentName", ""), status=summary.get("agentStatus", ""),
            version=summary.get("latestAgentVersion") or _DRAFT, description=summary.get("description", ""))
        self._try_section(agent, "knowledge_bases", self._read_agent_kbs)
        if agent.knowledge_bases:
            self._try_section(agent, "model", self._read_agent_model)
            self._try_section(agent, "functions", self._read_agent_functions)
        return agent

    @staticmethod
    def _try_section(agent: AgentLink, section: str, read: Callable[[AgentLink], None]) -> None:
        try:
            read(agent)
        except (ClientError, BotoCoreError) as exc:
            agent.errors[section] = _error_name(exc)

    def _read_agent_kbs(self, agent: AgentLink) -> None:
        attached = self._paginate("list_agent_knowledge_bases", "agentKnowledgeBaseSummaries", agentId=agent.id,
                                  agentVersion=agent.version)
        agent.knowledge_bases = {each["knowledgeBaseId"]: each.get("knowledgeBaseState") != "DISABLED"
                                 for each in attached}

    def _read_agent_model(self, agent: AgentLink) -> None:
        settings = self.client.get_agent(agentId=agent.id)["agent"]
        agent.model = _model_id(settings.get("foundationModel"))

    def _read_agent_functions(self, agent: AgentLink) -> None:
        groups = self._paginate("list_agent_action_groups", "actionGroupSummaries", agentId=agent.id,
                                agentVersion=agent.version)
        for group in groups:
            details = self.client.get_agent_action_group(
                agentId=agent.id, agentVersion=agent.version, actionGroupId=group["actionGroupId"])["agentActionGroup"]
            arn = (details.get("actionGroupExecutor") or {}).get("lambda")
            if arn:
                agent.functions.append(AgentFunction(arn, group.get("actionGroupName", "")))

    def check_role(self, role_arn: str, needs: list[RoleNeed]) -> list[RoleCheck]:
        """
        What the IAM policies of the role a knowledge base runs as say about each thing it needs, from IAM's policy
        simulator, which tries nothing: a bucket's own policy, a KMS key's or a collection's data access policy can
        still refuse it.
        """
        iam = self._cached_client("iam", lambda: self.session.client("iam", config=self._config))
        return self._map(lambda need: self._simulated(iam, role_arn, need), needs)

    @staticmethod
    def _simulated(iam: Any, role_arn: str, need: RoleNeed) -> RoleCheck:
        context = [{"ContextKeyName": "aws:ResourceAccount", "ContextKeyValues": [need.account],
                    "ContextKeyType": "string"}] if need.account else []
        try:
            answer = iam.simulate_principal_policy(  # read-only: IAM's policy simulator evaluates, changes nothing
                PolicySourceArn=role_arn, ActionNames=[need.action], ResourceArns=[need.resource],
                ContextEntries=context)
        except (ClientError, BotoCoreError) as exc:
            return RoleCheck(need, error=_error_name(exc))
        return decision_of(need, answer)
