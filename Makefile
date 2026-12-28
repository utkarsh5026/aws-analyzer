# Every target runs the task of the same name in makefile.py, which works without make too (Windows):
#
#   make lab                                 test the AI agent on your AWS account, in a browser tab (agent-lab/)
#   make lab ARGS="--demo"                   ... on a made-up account, with no AWS account or model key
#   make test ARGS="-k policy"               python makefile.py test -k policy
#   make demo SERVICE=dynamodb               python makefile.py demo dynamodb
#   make local                               try the package as pip would install it, without publishing it
#   make local ARGS="--live --profile dev"   ... and against your own AWS account (read-only)
#   make local-agent                         the same with the AI agent and every package it needs (Python 3.11+)
#   make notebook                            JupyterLab on that locally installed package
#   make envs                                the Python environments on this machine (a SageMaker notebook's conda ones)
#   make install-env                         install this checkout into ones you pick: it asks which, and what with
#   make install-env ARGS="--env pytorch_p310 --extras all --kernel --yes"   ... without questions
#   make web                                 build the web page (web/, needs Node) into src/aws_analyzer/server/static/dist/
#   make clean ARGS="--all --dry-run"        what clean --all would remove (the build folders and ~/.cache/aws-analyzer)
#
# make help lists every task. PYTHON is the checkout's .venv when there is one, else python3.

PYTHON ?= $(if $(wildcard .venv/bin/python),.venv/bin/python,python3)
ARGS ?=
SERVICE ?= s3

TASKS := lab setup test lint check evals build docs docs-serve web local local-agent notebook envs install-env clean

.DEFAULT_GOAL := help
.PHONY: help demo $(TASKS)

help:
	@$(PYTHON) makefile.py help

demo:
	@$(PYTHON) makefile.py demo $(SERVICE) $(ARGS)

$(TASKS):
	@$(PYTHON) makefile.py $@ $(ARGS)
