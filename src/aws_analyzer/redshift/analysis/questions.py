"""
The SQL that answers what AWS's API can't, pure: which queries are slow, wait, or fail, and which tables need care.
Only the database knows, and asking it means signing in to it and running a query, so nothing here is ever run: each is
text to copy into the query editor.
"""

from __future__ import annotations

from dataclasses import dataclass

from ..models import Warehouse

_LATELY = "dateadd(day, -1, getdate())"


@dataclass
class SqlQuestion:
    """
    A question about the warehouse's queries or tables, how to read the answer, and the SQL that gives it.
    """

    question: str
    reads_as: str
    sql: str


_RUNNING = SqlQuestion(
    "What's running or waiting now?",
    "Queued ones haven't started. cancel <session_id>; stops a session's query.",
    """select session_id, username, status, start_time,
       elapsed_time / 1000000 as seconds, left(query_text, 80) as query
from sys_query_history
where status in ('running', 'queued', 'planning')
order by start_time;""")

_SLOWEST = SqlQuestion(
    "Which queries took longest today?",
    "Compare waited with ran: a long wait is the queue's fault, a long run the query's or its tables'.",
    f"""select query_id, username, start_time,
       elapsed_time / 1000000 as seconds,
       queue_time / 1000000 as waited,
       execution_time / 1000000 as ran,
       left(query_text, 80) as query
from sys_query_history
where start_time > {_LATELY}
order by elapsed_time desc
limit 20;""")

_FAILED = SqlQuestion(
    "What do queries fail with?",
    "One line per message, the most frequent first.",
    f"""select trim(error_message) as error, count(*) as times, max(start_time) as last_time
from sys_query_history
where status = 'failed' and start_time > {_LATELY}
group by 1
order by times desc
limit 20;""")

_TABLE_CARE = SqlQuestion(
    "Which tables need care?",
    "stats_off over 10 wants ANALYZE, unsorted over 20 wants VACUUM, and skew_rows over 4 means one slice does most "
    "of the work: pick another distribution key.",
    """select "schema", "table", size as size_mb, tbl_rows, stats_off, unsorted, skew_rows
from svv_table_info
order by size desc
limit 20;""")


def _bill_question(prices: dict[str, float]) -> SqlQuestion:
    return SqlQuestion(
        "What did each day cost?",
        f"What was charged for compute, at ${prices['rpu_hour']:g} an RPU-hour.",
        f"""select trunc(start_time) as day,
       sum(charged_seconds) / 3600.0 as rpu_hours,
       sum(charged_seconds) / 3600.0 * {prices['rpu_hour']:g} as usd
from sys_serverless_usage
group by 1
order by 1 desc;""")


def sql_questions(warehouse: Warehouse, prices: dict[str, float]) -> list[SqlQuestion]:
    """
    The questions worth asking this kind of warehouse.
    """
    found = [_SLOWEST, _RUNNING, _FAILED, _TABLE_CARE]
    return [*found, _bill_question(prices)] if warehouse.is_serverless else found
