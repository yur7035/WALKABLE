
require('dotenv').config();

const BASE_URL = 'https://api.vworld.kr/req/wfs';
const LAYER_NAME = 'lt_c_a4subsidiarysection';

async function testSidewalk() {
    const params = new URLSearchParams({
        key: process.env.VWORLD_API_KEY,
        domain: process.env.VWORLD_DOMAIN,
        service: 'WFS',
        version: '2.0.0',
        request: 'GetFeature',
        typeName: LAYER_NAME,
        output: 'application/json',
        count: '5'
    });

    try {
        console.log('보도구간 데이터 요청 중...');
        console.log('레이어:', LAYER_NAME);

        const response = await fetch(`${BASE_URL}?${params}`);

        console.log('HTTP 상태:', response.status);

        const result = await response.text();

        let data;

        try {
            data = JSON.parse(result);
        } catch {
            console.log('JSON 변환 실패:');
            console.log(result.slice(0, 3000));
            return;
        }

        if (!response.ok || data.ExceptionReport || data.error) {
            console.log('API 오류:', data);
            return;
        }

        const features = data.features || [];

        console.log('\n가져온 데이터:', features.length, '개');

        features.forEach((feature, index) => {
            console.log(`\n========== 데이터 ${index + 1} ==========`);
            console.log('속성:', JSON.stringify(feature.properties, null, 2));
            console.log('공간정보:', feature.geometry?.type);
            console.log(
                '좌표 샘플:',
                JSON.stringify(feature.geometry?.coordinates).slice(0, 500)
            );
        });

    } catch (error) {
        console.error('요청 실패:', error.message);
    }
}

testSidewalk();
