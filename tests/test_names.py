"""
Tests for names typed in any case or with a typo (_kit/names.py) and a log searched in any case (_kit/logfilter.py).
"""

import re

import pytest

from aws_analyzer._kit.logfilter import LONGEST_PATTERN, any_case_pattern, holds_text
from aws_analyzer._kit.names import close_names, did_you_mean, matches_name, near_words, same_name


@pytest.mark.parametrize("match, found", [
    ("PROD-*", True), ("prod-orders", True), ("Orders", True), ("orders-*", False), ("*-Orders-V?", True), ("", True),
    (None, True), ("ordrs", False),
])
def test_a_match_takes_a_glob_or_part_of_a_name_in_any_case(match, found):
    assert matches_name("Prod-Orders-v2", match) is found


def test_a_name_is_the_same_in_another_case_only_when_one_is_meant():
    assert same_name("ORDERS-etl", ["orders-etl", "orders"]) == "orders-etl"
    assert same_name("Orders", ["Orders", "orders"]) == "Orders"
    assert same_name("ORDERS", ["Orders", "orders"]) is None
    assert same_name("ordrs", ["orders"]) is None


def test_close_names_forgive_case_typos_and_parts():
    names = ["orders-etl", "Report-API", "churn"]
    assert close_names("ordrs-etl", names) == ["orders-etl"]
    assert close_names("REPORT-APY", names) == ["Report-API"]
    assert close_names("etl", names) == ["orders-etl"]
    assert close_names("", names) == [] and did_you_mean([]) == ""
    assert did_you_mean(["a", "b"]) == " Did you mean 'a' or 'b'?"


def test_near_words_are_for_words_that_arent_there():
    code = ["def load_orders(customer_id): return TABLE"]
    assert near_words("custmer_id", code) == ["customer_id"]
    assert near_words("Customer_Id", code) == [] and near_words("zebra", code) == []


@pytest.mark.parametrize("phrases, line", [
    (["KeyError"], "keyerror: x"), (["task timed out", "x9"], "Task TIMED out"), (["a.b(c)"], "A.B(C)"),
])
def test_a_log_pattern_takes_either_case(phrases, line):
    pattern = any_case_pattern(phrases)
    assert pattern[0] == pattern[-1] == "%" and re.search(pattern[1:-1], line)


def test_a_log_pattern_stays_inside_what_cloudwatch_takes():
    assert len(any_case_pattern(["word" * 200, "other" * 200])) <= LONGEST_PATTERN
    assert any_case_pattern([]) == "" and any_case_pattern(["é"]) == '"é"'
    assert holds_text("KeyError: 'x'", "KEYERROR") and not holds_text("fine", "x")
