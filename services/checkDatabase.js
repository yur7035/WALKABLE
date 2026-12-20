
const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');

async function checkDatabase() {
    try {
        const dbPath = path.join(__dirname, '..', 'database', 'walkable.db');

        if (!fs.existsSync(dbPath)) {
            throw new Error('database/walkable.db 파일을 찾을 수 없습니다.');
        }

        const SQL = await initSqlJs();
        const buffer = fs.readFileSync(dbPath);
        const db = new SQL.Database(buffer);

        console.log('\n========== WALKABLE 기존 DB 확인 ==========\n');

        for (const table of ['parks', 'trails']) {
            console.log(`\n[${table} 테이블]`);

            const tableInfo = db.exec(`PRAGMA table_info(${table})`);

            if (!tableInfo.length || !tableInfo[0].values.length) {
                console.log('테이블이 없습니다.');
                continue;
            }

            console.log('컬럼 정보:');

            for (const column of tableInfo[0].values) {
                console.log(`- ${column[1]} (${column[2]})`);
            }

            const countResult = db.exec(
                `SELECT COUNT(*) FROM ${table}`
            );

            console.log(`저장된 데이터: ${countResult[0].values[0][0]}개`);
        }

        console.log('\n===========================================\n');

        db.close();

    } catch (error) {
        console.error('DB 확인 실패:', error.message);
    }
}

checkDatabase();
