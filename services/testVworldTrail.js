
require('dotenv').config();

const BASE_URL = 'https://api.vworld.kr/req/wfs';

// 확인할 등산로 레이어
const LAYER_NAME = 'lt_l_frstclimb';

async function testVworldTrail() {
    const apiKey = process.env.VWORLD_API_KEY;
    const domain = process.env.VWORLD_DOMAIN;

    if (!apiKey || !domain) {
        console.error('브이월드 인증키 또는 도메인이 없습니다.');
        return;
    }

    // WFS 실제 데이터 요청
    const params = new URLSearchParams({
        key: apiKey,
        domain: domain,
        service: 'WFS',
        version: '2.0.0',
        request: 'GetFeature',
        typeName: LAYER_NAME,
        output: 'application/json',
        count: '5'
    });

    const requestUrl = `${BASE_URL}?${params.toString()}`;

    try {
        console.log('브이월드 등산로 데이터 요청 중...');
        console.log('레이어:', LAYER_NAME);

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
            console.log('JSON 변환 실패 또는 XML 오류 응답입니다.');
            console.log(result.slice(0, 3000));
            return;
        }

        // API 오류 확인
        if (data.ExceptionReport || data.error) {
            console.log('브이월드 API 오류:', data);
            return;
        }

        // GeoJSON 데이터 확인
        const features = data.features || [];

        console.log('\n데이터 요청 성공!');
        console.log('가져온 데이터:', features.length, '개');

        if (features.length === 0) {
            console.log('데이터가 없습니다.');
            console.log(JSON.stringify(data, null, 2).slice(0, 3000));
            return;
        }

        // 샘플 데이터 출력
        features.forEach((feature, index) => {
            console.log(`\n========== 데이터 ${index + 1} ==========`);

            console.log('속성 정보:');
            console.log(
                JSON.stringify(feature.properties, null, 2)
            );

            console.log('공간정보 유형:');
            console.log(feature.geometry?.type || '없음');

            console.log('좌표 샘플:');
            console.log(
                JSON.stringify(feature.geometry?.coordinates).slice(0, 500)
            );
        });

        console.log('\n등산로 샘플 확인 완료!');

    } catch (error) {
        console.error('요청 실패:', error.message);
    }
}

testVworldTrail();
