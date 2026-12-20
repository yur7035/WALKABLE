const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');

// 데이터베이스 파일 경로
const dbPath = path.join(__dirname, 'walkable.db');

// SQLite 초기화
async function connectDB() {
    const SQL = await initSqlJs({
        locateFile: file =>
            require.resolve('sql.js/dist/' + file)
    });

    // 기존 데이터베이스가 있으면 불러오기
    let db;

    if (fs.existsSync(dbPath)) {
        const fileBuffer = fs.readFileSync(dbPath);
        db = new SQL.Database(fileBuffer);
    } else {
        db = new SQL.Database();
    }

    // 산책로 테이블 생성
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

    // 데이터베이스 파일 저장 함수
    function saveDB() {
        const data = db.export();
        const buffer = Buffer.from(data);
        fs.writeFileSync(dbPath, buffer);
    }

    // 테이블 생성 내용을 파일에 저장
    saveDB();

    console.log('SQLite 데이터베이스 연결 성공!');
    console.log('산책로 테이블 생성 완료!');

    return { db, saveDB };
}

module.exports = connectDB;
