
require('dotenv').config();

const BASE_URL = 'https://api.vworld.kr/req/wfs';
const LAYER_NAME = 'lt_c_pw1pathway';

async function testVworldWalkway() {
    const apiKey = process.env.VWORLD_API_KEY;
    const domain = process.env.VWORLD_DOMAIN;

    if (!apiKey || !domain) {
        console.error('브이월드 인증키 또는 도메인이 없습니다.');
        return;
    }

    const params = new URLSearchParams({
        key: apiKey,
        domain: domain,
        service: 'WFS',
        version: '2.0.0',
        request: 'GetFeature',
        typeName: LAYER_NAME,
        output: 'application/json',
        count: '500'
    });

    const requestUrl = `${BASE_URL}?${params.toString()}`;

    try {
        console.log('보도 및 자전거도로 데이터 분석 중...');

        const response = await fetch(requestUrl);
        const result = await response.text();

        console.log('\nHTTP 상태:', response.status);

        if (!response.ok) {
            console.log(result.slice(0, 3000));
            return;
        }

        let data;

        try {
            data = JSON.parse(result);
        } catch {
            console.log('JSON 변환 실패');
            console.log(result.slice(0, 3000));
            return;
        }

        if (data.ExceptionReport || data.error) {
            console.log('API 오류:', data);
            return;
        }

        const features = data.features || [];

        console.log('\n가져온 데이터:', features.length, '개');

        if (features.length === 0) {
            console.log('데이터가 없습니다.');
            return;
        }

        // pathtype별 개수 집계
        const typeCounts = {};

        features.forEach(feature => {
            const type = feature.properties?.pathtype || '정보 없음';
            typeCounts[type] = (typeCounts[type] || 0) + 1;
        });

        console.log('\n========== 보도 유형별 개수 ==========');

        Object.entries(typeCounts)
            .sort((a, b) => b[1] - a[1])
            .forEach(([type, count]) => {
                console.log(`유형 ${type}: ${count}개`);
            });

        // 데이터 속성 샘플
        console.log('\n========== 속성 샘플 ==========');

        features.slice(0, 10).forEach((feature, index) => {
            console.log(`\n데이터 ${index + 1}`);
            console.log(JSON.stringify(feature.properties, null, 2));
        });

        // 공간정보 범위 확인
        function collectCoordinates(coords, result = []) {
            if (
                Array.isArray(coords) &&
                typeof coords[0] === 'number'
            ) {
                result.push(coords);
            } else if (Array.isArray(coords)) {
                coords.forEach(item => collectCoordinates(item, result));
            }

            return result;
        }

        const allCoordinates = [];

        features.forEach(feature => {
            if (feature.geometry?.coordinates) {
                collectCoordinates(
                    feature.geometry.coordinates,
                    allCoordinates
                );
            }
        });

        if (allCoordinates.length > 0) {
            const xs = allCoordinates.map(coord => coord[0]);
            const ys = allCoordinates.map(coord => coord[1]);

            console.log('\n========== 좌표 범위 ==========');
            console.log('좌표 개수:', allCoordinates.length);
            console.log('최소 X:', Math.min(...xs));
            console.log('최대 X:', Math.max(...xs));
            console.log('최소 Y:', Math.min(...ys));
            console.log('최대 Y:', Math.max(...ys));
        }

        console.log('\n보도 데이터 분석 완료!');

    } catch (error) {
        console.error('요청 실패:', error.message);
    }
}

testVworldWalkway();
