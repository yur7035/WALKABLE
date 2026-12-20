const fs = require('fs');
const path = require('path');
const iconv = require('iconv-lite');
const { parse } = require('csv-parse/sync');

const connectDB = require('../database/db');

// 공원 CSV 파일 경로
const CSV_PATH = path.join(
    __dirname,
    '..',
    'data',
    'parks.csv'
);

// 빈 문자열은 null로 변환
function textOrNull(value) {
    if (value === undefined || value === null) {
        return null;
    }

    const text = String(value).trim();

    return text === '' ? null : text;
}

// 숫자 데이터 변환
function numberOrNull(value) {
    if (value === undefined || value === null || value === '') {
        return null;
    }

    const number = Number(value);

    return Number.isFinite(number) ? number : null;
}

// 공원 데이터 가져오기
async function importParks() {
    try {
        console.log('전국 공원 데이터 수집 시작!');

        // CSV 파일 존재 확인
        if (!fs.existsSync(CSV_PATH)) {
            throw new Error(
                'parks.csv 파일을 data 폴더에서 찾을 수 없습니다.'
            );
        }

        // CSV 파일 읽기
        const fileBuffer = fs.readFileSync(CSV_PATH);

        // 한국 공공데이터 CSV 인코딩 변환
        const csvText = iconv.decode(fileBuffer, 'cp949');

        // CSV 내용을 객체 배열로 변환
        const records = parse(csvText, {
            columns: true,
            skip_empty_lines: true,
            trim: true,
            bom: true
        });

        console.log(`CSV 데이터 확인 완료: ${records.length}개`);

        // SQLite 연결
        const { db, saveDB } = await connectDB();

        // 공원 테이블 생성
        db.run(`
            CREATE TABLE IF NOT EXISTS parks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                management_no TEXT,
                name TEXT NOT NULL,
                park_type TEXT,
                road_address TEXT,
                parcel_address TEXT,
                latitude REAL,
                longitude REAL,
                area REAL,
                sports_facilities TEXT,
                play_facilities TEXT,
                convenience_facilities TEXT,
                culture_facilities TEXT,
                other_facilities TEXT,
                designated_date TEXT,
                managing_agency TEXT,
                phone TEXT,
                data_date TEXT,
                provider_code TEXT,
                provider_name TEXT
            )
        `);

        // 기존 공원 데이터 초기화
        db.run('DELETE FROM parks');

        // 공원 데이터 저장 준비
        const insert = db.prepare(`
            INSERT INTO parks (
                management_no,
                name,
                park_type,
                road_address,
                parcel_address,
                latitude,
                longitude,
                area,
                sports_facilities,
                play_facilities,
                convenience_facilities,
                culture_facilities,
                other_facilities,
                designated_date,
                managing_agency,
                phone,
                data_date,
                provider_code,
                provider_name
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);

        let savedCount = 0;
        let skippedCount = 0;

        // CSV 데이터 한 줄씩 저장
        for (const park of records) {
            const latitude = numberOrNull(park['위도']);
            const longitude = numberOrNull(park['경도']);
            const name = textOrNull(park['공원명']);

            // 이름 또는 좌표가 잘못된 데이터 제외
            if (
                !name ||
                latitude === null ||
                longitude === null ||
                latitude < -90 ||
                latitude > 90 ||
                longitude < -180 ||
                longitude > 180
            ) {
                skippedCount++;
                continue;
            }

            insert.run([
                textOrNull(park['관리번호']),
                name,
                textOrNull(park['공원구분']),
                textOrNull(park['소재지도로명주소']),
                textOrNull(park['소재지지번주소']),
                latitude,
                longitude,
                numberOrNull(park['공원면적']),
                textOrNull(park['공원보유시설(운동시설)']),
                textOrNull(park['공원보유시설(유희시설)']),
                textOrNull(park['공원보유시설(편익시설)']),
                textOrNull(park['공원보유시설(교양시설)']),
                textOrNull(park['공원보유시설(기타시설)']),
                textOrNull(park['지정고시일']),
                textOrNull(park['관리기관명']),
                textOrNull(park['전화번호']),
                textOrNull(park['데이터기준일자']),
                textOrNull(park['제공기관코드']),
                textOrNull(park['제공기관명'])
            ]);

            savedCount++;
        }

        insert.free();

        // 데이터베이스 파일 저장
        saveDB();

        // 공원 종류별 개수 확인
        const typeResult = db.exec(`
            SELECT park_type, COUNT(*) AS count
            FROM parks
            GROUP BY park_type
            ORDER BY count DESC
        `);

        console.log('');
        console.log('--------------------------------');
        console.log('전국 공원 데이터 저장 완료!');
        console.log(`전체 CSV 데이터: ${records.length}개`);
        console.log(`저장된 공원: ${savedCount}개`);
        console.log(`제외된 데이터: ${skippedCount}개`);
        console.log('--------------------------------');

        if (typeResult.length > 0) {
            console.log('공원 종류별 데이터:');

            for (const row of typeResult[0].values) {
                console.log(`${row[0]}: ${row[1]}개`);
            }
        }

        console.log('--------------------------------');

    } catch (error) {
        console.error('공원 데이터 저장 실패!');
        console.error(error.message);
    }
}

importParks();