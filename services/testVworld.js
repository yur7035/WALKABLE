
require('dotenv').config();

const BASE_URL = 'https://api.vworld.kr/req/wfs';

async function testVworld() {
    const apiKey = process.env.VWORLD_API_KEY;
    const domain = process.env.VWORLD_DOMAIN;

    if (!apiKey || !domain) {
        console.error('VWORLD_API_KEY 또는 VWORLD_DOMAIN이 없습니다.');
        return;
    }

    // WFS에서 제공하는 레이어 목록 요청
    const params = new URLSearchParams({
        key: apiKey,
        domain: domain,
        service: 'WFS',
        version: '1.1.0',
        request: 'GetCapabilities'
    });

    const requestUrl = `${BASE_URL}?${params.toString()}`;

    try {
        console.log('브이월드 WFS 연결 중...\n');

        const response = await fetch(requestUrl);
        const result = await response.text();

        console.log('HTTP 상태:', response.status);

        if (!response.ok) {
            console.log(result);
            return;
        }

        // API 오류 응답 확인
        if (
            result.includes('ServiceException') ||
            result.includes('ExceptionReport')
        ) {
            console.log('브이월드 API 오류:');
            console.log(result);
            return;
        }

        // XML에서 레이어 이름 추출
        const featureTypes = [
            ...result.matchAll(
                /<FeatureType>([\s\S]*?)<\/FeatureType>/g
            )
        ];

        if (featureTypes.length === 0) {
            console.log('레이어 목록을 찾지 못했습니다.');
            console.log(result.slice(0, 3000));
            return;
        }

        console.log('WFS 연결 성공!');
        console.log(`확인된 레이어: ${featureTypes.length}개\n`);

        featureTypes.forEach((feature, index) => {
            const content = feature[1];

            const name = content.match(
                /<Name>([\s\S]*?)<\/Name>/
            );

            const title = content.match(
                /<Title>([\s\S]*?)<\/Title>/
            );

            console.log(`${index + 1}. ${title?.[1] || '이름 없음'}`);
            console.log(`   레이어명: ${name?.[1] || '확인 불가'}`);
        });

        // 전체 응답 일부를 파일로 저장하지 않고 콘솔에서 확인
        console.log('\n레이어 확인 완료!');

    } catch (error) {
        console.error('WFS 연결 실패:', error.message);
    }
}

testVworld();
