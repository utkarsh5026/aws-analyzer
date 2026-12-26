"""
The SQL that answers what AWS's API can't, pure: who holds the connections, what blocks what, and which tables take the
space. Only the database knows, and asking it means signing in, so nothing here is ever run: each is text to copy.
"""

from __future__ import annotations

from dataclasses import dataclass

from ..helpers import is_mysql, is_postgres
from ..models import Database


@dataclass
class SqlQuestion:
    """
    A question about the database, how to read the answer, and the SQL that gives it.
    """

    question: str
    reads_as: str
    sql: str


_POSTGRES = [
    SqlQuestion("Who holds the connections?",
                "Many 'idle' ones mean an application that opens more than it uses, or never closes them.",
                """select usename, application_name, state, count(*) as connections
from pg_stat_activity
where datname is not null
group by 1, 2, 3
order by connections desc;"""),
    SqlQuestion("What has been running longest?",
                "A long 'idle in transaction' holds locks and stops clean-up. select pg_cancel_backend(pid); stops one.",
                """select pid, usename, state, now() - xact_start as open_for, left(query, 80) as query
from pg_stat_activity
where xact_start is not null
order by xact_start
limit 20;"""),
    SqlQuestion("What blocks what?", "One line per waiting session, with the session it waits for.",
                """select waiting.pid as waiting, blocking.pid as blocked_by,
       left(waiting.query, 60) as waiting_query, left(blocking.query, 60) as blocking_query
from pg_stat_activity as waiting
join pg_stat_activity as blocking on blocking.pid = any(pg_blocking_pids(waiting.pid));"""),
    SqlQuestion("Which tables take the space?",
                "Many dead rows mean clean-up can't keep up: vacuum (analyze) <table>; makes their space usable again.",
                """select relname as table_name, pg_size_pretty(pg_total_relation_size(relid)) as size,
       n_live_tup as live_rows, n_dead_tup as dead_rows, last_autovacuum
from pg_stat_user_tables
order by pg_total_relation_size(relid) desc
limit 20;"""),
]

_MYSQL = [
    SqlQuestion("Who holds the connections?",
                "Many in 'Sleep' mean an application that opens more than it uses, or never closes them.",
                """select user, command, count(*) as connections, max(time) as longest_seconds
from information_schema.processlist
group by user, command
order by connections desc;"""),
    SqlQuestion("What has been running longest?", "call mysql.rds_kill_query(<id>); stops one.",
                """select id, user, time as seconds, state, left(info, 80) as query
from information_schema.processlist
where command <> 'Sleep'
order by time desc
limit 20;"""),
    SqlQuestion("Which transactions stay open?", "An old one holds locks, and keeps old rows on the disk.",
                """select trx_mysql_thread_id as id, trx_started, trx_rows_locked, left(trx_query, 80) as query
from information_schema.innodb_trx
order by trx_started
limit 20;"""),
    SqlQuestion("Which tables take the space?",
                "data_free is space inside the table that's empty: optimize table <table>; gives it back.",
                """select table_schema, table_name, table_rows,
       round((data_length + index_length) / 1024 / 1024 / 1024, 2) as gb,
       round(data_free / 1024 / 1024 / 1024, 2) as free_gb
from information_schema.tables
order by data_length + index_length desc
limit 20;"""),
]


def sql_questions(database: Database) -> list[SqlQuestion]:
    """
    The questions worth asking in the engine's own SQL; none for one it doesn't know.
    """
    if is_postgres(database.engine):
        return list(_POSTGRES)
    return list(_MYSQL) if is_mysql(database.engine) else []
