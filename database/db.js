
const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');

// 데이터베이스 파일 경로
const dbPath = path.join(__dirname, 'walkable.db');

// 데이터베이스 중복 초기화 방지
let databasePromise = null;

// SQLite 초기화
async function connectDB() {
    if (databasePromise) {
        return databasePromise;
    }

    databasePromise = (async () => {
        const SQL = await initSqlJs({
            locateFile: file =>
                require.resolve('sql.js/dist/' + file)
        });

        let db;

        // 기존 데이터베이스 파일 불러오기
        if (fs.existsSync(dbPath)) {
            const fileBuffer = fs.readFileSync(dbPath);
            db = new SQL.Database(fileBuffer);
        } else {
            // Vercel에서 DB 파일이 없으면 오류 발생
            if (process.env.VERCEL) {
                throw new Error('배포된 데이터베이스 파일을 찾을 수 없습니다.');
            }

            db = new SQL.Database();
        }

        // 숲길 테이블 확인 및 생성
        db.run(`
            CREATE TABLE IF NOT EXISTS trails (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                address TEXT,
                latitude REAL,
                longitude REAL,
                length_km REAL,
                difficulty TEXT,
                description TEXT
            )
        `);

        // 데이터베이스 저장
        function saveDB() {
            // Vercel에서는 배포 파일을 수정하지 않음
            if (process.env.VERCEL) {
                return;
            }

            const data = db.export();
            const buffer = Buffer.from(data);

            fs.writeFileSync(dbPath, buffer);
        }

        // 로컬 환경에서만 초기 DB 저장
        if (!process.env.VERCEL) {
            saveDB();
        }

        console.log('SQLite 데이터베이스 연결 성공!');

        return { db, saveDB };
    })().catch(error => {
        databasePromise = null;
        throw error;
    });

    return databasePromise;
}

module.exports = connectDB;
