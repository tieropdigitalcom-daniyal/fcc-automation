"""Exercise the Node file workbench against an isolated real PostgreSQL database."""
import os
import subprocess
import uuid
from pathlib import Path
import embedded_postgres
import psycopg
from psycopg import sql

root = Path(__file__).resolve().parents[1]
data = root / 'runtime' / 'studio-postgres-verification'
data.mkdir(parents=True, exist_ok=True)
with embedded_postgres.get_server(data, cleanup_mode='stop') as server:
    uri = server.get_uri()
    name = 'studio_test_' + uuid.uuid4().hex
    with psycopg.connect(uri, autocommit=True) as conn:
        print(conn.execute('select version()').fetchone()[0], flush=True)
        conn.execute(sql.SQL('create database {}').format(sql.Identifier(name)))
    target = uri.rsplit('/', 1)[0] + '/' + name
    env = dict(os.environ, FCCS_TEST_DATABASE_URL=target)
    result = subprocess.run(['node', '--experimental-strip-types', '--test', 'tests/workflow.test.ts'], cwd=root / 'apps' / 'web', env=env)
    if result.returncode:
        raise SystemExit(result.returncode)
    with psycopg.connect(target, autocommit=True) as conn:
        count = conn.execute('select count(*) from fccs_file_audit').fetchone()[0]
        print(f'Persisted {count} immutable audit events', flush=True)
        try:
            conn.execute('delete from fccs_file_audit')
            raise RuntimeError('Audit deletion was incorrectly allowed')
        except psycopg.errors.RaiseException:
            print('Audit deletion correctly rejected by database trigger', flush=True)
