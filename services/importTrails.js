
require('dotenv').config();

const fs = require('fs');
const path = require('path');
const connectDB = require('../database/db');

const API_URL =
    'https://apis.data.go.kr/B553662/frtrlGuidFaciInfoService/getFrtrlGuidFaciInfoList';

// 한 번에 가져올 데이터 개수
const NUM_OF_ROWS = 100;

// 수집 진행 상황을 저장할 파일
const PROGRESS_PATH = path.join(
    __dirname,
    'trail-import-progress.json'
);

// 다음 요청 전 잠시 대기
function wait(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

// API 데이터 가져오기
async function getTrailData(pageNo) {
    const params = new URLSearchParams({
        serviceKey: process.env.TRAIL_API_KEY,
        pageNo: String(pageNo),
        numOfRows: String(NUM_OF_ROWS),
        type: 'json'
    });

    const requestURL = `${API_URL}?${params}`;

    // 최대 5번 재시도
    for (let attempt = 1; attempt <= 5; attempt++) {
        try {
            const response = await fetch(requestURL);

            if (!response.ok) {
                throw new Error(`API 요청 오류: ${response.status}`);
            }

            const data = await response.json();
            const header = data.response?.header;

            if (!header || header.resultCode !== '0') {
                throw new Error(
                    `API 오류: ${header?.resultMsg || '응답 오류'}`
                );
            }

            const body = data.response.body;
            let items = body?.items?.item || [];

            if (!Array.isArray(items)) {
                items = [items];
            }

            return {
                items,
                totalCount: Number(body.totalCount || 0)
            };

        } catch (error) {
            console.log(
                `${pageNo}페이지 요청 실패 (${attempt}/5): ${error.message}`
            );

            if (attempt === 5) {
                throw error;
            }

            // 재시도할 때마다 대기 시간 증가
            const delay = attempt * 3000;

            console.log(`${delay / 1000}초 후 다시 요청합니다.`);
            await wait(delay);
        }
    }
}

// 중간 수집 데이터 저장
function saveProgress(nextPage, totalCount, allItems) {
    const progress = {
        nextPage,
        totalCount,
        numOfRows: NUM_OF_ROWS,
        items: Array.from(allItems.values())
    };

    fs.writeFileSync(
        PROGRESS_PATH,
        JSON.stringify(progress, null, 2),
        'utf8'
    );
}

// 기존 수집 기록 불러오기
function loadProgress() {
    if (!fs.existsSync(PROGRESS_PATH)) {
        return null;
    }

    try {
        const progress = JSON.parse(
            fs.readFileSync(PROGRESS_PATH, 'utf8')
        );

        // 페이지당 수집 개수가 달라졌다면 이어서 수집하지 않음
        if (progress.numOfRows !== NUM_OF_ROWS) {
            console.log('기존 수집 설정이 달라 새로 시작합니다.');
            return null;
        }

        return progress;

    } catch (error) {
        console.log('기존 수집 기록을 읽지 못했습니다.');
        return null;
    }
}

// SQLite에 최종 저장
async function saveTrailsToDB(allItems) {
    const { db, saveDB } = await connectDB();

    db.run('DELETE FROM trails');

    const insert = db.prepare(`
        INSERT INTO trails
        (name, address, latitude, longitude, length_km, difficulty, description)
        VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    for (const trail of allItems.values()) {
        insert.run([
            trail.name,
            trail.address,
            trail.latitude,
            trail.longitude,
            null,
            '정보 없음',
            trail.description
        ]);
    }

    insert.free();
    saveDB();

    console.log('--------------------------------');
    console.log('전국 숲길 데이터 저장 완료!');
    console.log(`최종 저장 데이터: ${allItems.size}개`);
    console.log('--------------------------------');

    // 최종 저장이 성공하면 진행 기록 삭제
    if (fs.existsSync(PROGRESS_PATH)) {
        fs.unlinkSync(PROGRESS_PATH);
    }
}

// 전체 데이터 수집
async function importTrails() {
    try {
        if (!process.env.TRAIL_API_KEY) {
            throw new Error('.env 파일에 API 인증키가 없습니다.');
        }

        console.log('전국 숲길 데이터 수집 시작!');

        const progress = loadProgress();

        const allItems = new Map();

        let pageNo = 1;
        let totalCount = 0;

        // 이전에 수집한 데이터가 있다면 이어서 시작
        if (progress) {
            pageNo = progress.nextPage;
            totalCount = progress.totalCount;

            for (const item of progress.items) {
                allItems.set(item.poiId, item);
            }

            console.log('기존 수집 기록을 발견했습니다!');
            console.log(`이전 수집 데이터: ${allItems.size}개`);
            console.log(`${pageNo}페이지부터 이어서 수집합니다.`);
        }

        while (true) {
            console.log(`${pageNo}페이지 데이터 가져오는 중...`);

            const result = await getTrailData(pageNo);

            totalCount = result.totalCount;

            for (const item of result.items) {
                // 숲길 진입 지점만 수집
                if (item.plcTypeCd !== 'ENTRY') continue;

                const latitude = Number(item.lat);
                const longitude = Number(item.lot);

                // 좌표가 올바른지 확인
                if (
                    !Number.isFinite(latitude) ||
                    !Number.isFinite(longitude) ||
                    latitude < -90 || latitude > 90 ||
                    longitude < -180 || longitude > 180
                ) {
                    continue;
                }

                const poiId = item.poiId;

                if (poiId == null) continue;

                if (!allItems.has(poiId)) {
                    allItems.set(poiId, {
                        poiId,
                        name: item.frtrlNm || item.plcNm || '이름 없는 숲길',
                        address: item.plcNm || '',
                        latitude,
                        longitude,
                        description: item.explnCn || '숲길 진입 지점'
                    });
                }
            }

            console.log(
                `현재까지 ${allItems.size}개 입구 데이터 수집`
            );

            // 다음 페이지 번호 계산
            const nextPage = pageNo + 1;

            // 현재 페이지까지의 수집 기록 저장
            saveProgress(nextPage, totalCount, allItems);

            // 모든 페이지를 수집했는지 확인
            if (pageNo * NUM_OF_ROWS >= totalCount) {
                break;
            }

            pageNo = nextPage;

            // API 서버에 부담을 주지 않도록 잠시 대기
            await wait(500);
        }

        console.log('API 데이터 수집 완료!');
        console.log(`전체 API 데이터: ${totalCount}개`);
        console.log(`저장할 숲길 입구: ${allItems.size}개`);

        if (allItems.size === 0) {
            throw new Error('저장할 숲길 입구 데이터가 없습니다.');
        }

        await saveTrailsToDB(allItems);

    } catch (error) {
        console.error('데이터 수집이 중단되었습니다.');
        console.error(error.message);

        console.log('');
        console.log('지금까지 수집한 데이터는 중간 저장되어 있습니다.');
        console.log('잠시 후 같은 명령어를 다시 실행하면 이어서 진행합니다.');
    }
}

importTrails();
