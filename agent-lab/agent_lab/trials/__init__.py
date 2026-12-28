"""
Testing the agent on what's true in the account right now. A bank of fixed questions only works on data whose answers
someone knows beforehand; here nobody does, so each trial works them out first:

1. facts: the service's analyzer reads the account as it is (<service>_facts.py, on what reading.py
   shares) into a FactSheet: short sentences, each with a key, and none written by a model.
2. questions: a model (the helper) writes questions from that sheet, each with the points a right answer states and
   the facts they rest on (questions.py). A point holding a number or a name its facts don't is turned down, so the
   helper can't make up an answer.
3. answers: the agent answers each one, knowing nothing of the sheet, with its own tools on the same account.
4. marks: the helper compares the answer with the points and the sheet (marking.py). Each mark must quote the answer,
   and a quote that isn't in it counts for nothing; the agent's own check_grounding() adds what no tool returned. The
   marker is itself tested, on answers known to be right and wrong.
5. causes: code, not a model, follows what an answer got wrong from the facts through what the tools returned to what
   it said, and names the link that broke (diagnosis.py, on values.py).

runner.py's TrialRunner puts them together, several questions at a time, and tells a listener everything as it
happens, which is what the lab's page draws. A new service is a <service>_facts.py and its line in FACT_READERS.
"""

from __future__ import annotations

from .apigateway_facts import read_apigateway_facts
from .bedrock_kb_facts import read_bedrock_kb_facts
from .diagnosis import CAUSES, Slip, diagnose
from .dynamodb_facts import read_dynamodb_facts
from .facts import Fact, FactSheet, Subject
from .helper import Helper, TrialProblem, agent_like, agent_on
from .lambda_facts import read_lambda_facts
from .marking import Mark, PointMark, WrongClaim
from .questions import Point, TrialQuestion, question_kinds
from .runner import FACT_READERS, TrialEvent, TrialPlan, TrialRunner
from .s3_facts import read_s3_facts
from .stepfunctions_facts import read_stepfunctions_facts

__all__ = ["CAUSES", "FACT_READERS", "Fact", "FactSheet", "Helper", "Mark", "Point", "PointMark", "Slip", "Subject", "TrialEvent",
           "TrialPlan", "TrialProblem", "TrialQuestion", "TrialRunner", "WrongClaim", "agent_like", "agent_on", "diagnose",
           "question_kinds", "read_apigateway_facts", "read_bedrock_kb_facts", "read_dynamodb_facts", "read_lambda_facts",
           "read_s3_facts", "read_stepfunctions_facts"]
