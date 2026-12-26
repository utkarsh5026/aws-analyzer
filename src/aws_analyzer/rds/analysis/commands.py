"""
The AWS CLI commands the findings show, pure. None is ever run.
"""

from __future__ import annotations

from ..models import Database, Member


def modify_member(member: Member, option: str) -> str:
    return f"aws rds modify-db-instance --db-instance-identifier {member.name} {option} --apply-immediately"


def modify_database(database: Database, option: str) -> str:
    """
    Changes a setting of the whole database: the cluster's when it is one, else its only instance's.
    """
    if database.is_cluster:
        return f"aws rds modify-db-cluster --db-cluster-identifier {database.name} {option} --apply-immediately"
    return f"aws rds modify-db-instance --db-instance-identifier {database.name} {option} --apply-immediately"


def stop(database: Database) -> str:
    if database.is_cluster:
        return f"aws rds stop-db-cluster --db-cluster-identifier {database.name}"
    return f"aws rds stop-db-instance --db-instance-identifier {database.name}"


def upgrade_targets(database: Database) -> str:
    """
    Lists the versions it can be upgraded to; it changes nothing.
    """
    return (f"aws rds describe-db-engine-versions --engine {database.engine} --engine-version {database.version} "
            "--query 'DBEngineVersions[].ValidUpgradeTarget[].EngineVersion'")


def add_reader(database: Database, instance_class: str) -> str:
    return (f"aws rds create-db-instance --db-instance-identifier {database.name}-reader --db-cluster-identifier "
            f"{database.name} --engine {database.engine} --db-instance-class {instance_class}")
