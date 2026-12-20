
require('dotenv').config();

const { Pool } = require('pg');

let pool = null;

async function connectDB() {
    if (!process.env.DATABASE_URL) {
        throw new Error('DATABASE_URL 환경 변수가 설정되지 않았습니다.');
    }

    if (!pool) {
        pool = new Pool({
            connectionString: process.env.DATABASE_URL,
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

    console.log('Neon PostgreSQL 연결 성공!');

    return { pool };
}

module.exports = connectDB;
