
require('dotenv').config();

const { Pool } = require('pg');

let pool = null;

async function connectDB() {
    const databaseUrl =
        process.env.DATABASE_URL ||
        process.env.WALKABLE_NEON_DATABASE_URL;

    if (!databaseUrl) {
        throw new Error('Neon 데이터베이스 환경변수가 설정되지 않았습니다.');
    }

    if (!pool) {
        pool = new Pool({
            connectionString: databaseUrl,
            ssl: {
                rejectUnauthorized: false
            },
            max: 5,
            idleTimeoutMillis: 30000,
            connectionTimeoutMillis: 10000
        });

        pool.on('error', error => {
            console.error('PostgreSQL 연결 오류:', error);
        });
    }

    await pool.query('SELECT 1');

    return { pool };
}

module.exports = connectDB;
