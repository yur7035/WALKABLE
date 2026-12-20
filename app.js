
const express = require('express');
const path = require('path');
const connectDB = require('./database/db');

const app = express();
const PORT = process.env.PORT || 3000;

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// API 인증키의 URL 인코딩을 정리
function getServiceKey(key) {
    if (!key) {
        throw new Error('API 인증키 환경변수가 없습니다.');
    }

    try {
        return decodeURIComponent(key);
    } catch (error) {
        return key;
    }
}

// 생활안전지도 API 공통 요청 (자외선 조회용)
async function requestSafeMap(endpoint, serviceKey, params = {}) {
    const url = new URL(`https://www.safemap.go.kr/openapi2/${endpoint}`);

    url.searchParams.set('serviceKey', getServiceKey(serviceKey));
    url.searchParams.set('pageNo', '1');
    url.searchParams.set('numOfRows', '1000');
    url.searchParams.set('returnType', 'json');

    Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined && value !== null) {
            url.searchParams.set(key, String(value));
        }
    });

    const response = await fetch(url, {
        headers: {
            Accept: 'application/json'
        },
        signal: AbortSignal.timeout(15000)
    });

    const text = await response.text();

    if (!response.ok) {
        throw new Error(`생활안전지도 API HTTP 오류: ${response.status}`);
    }

    let data;

    try {
        data = JSON.parse(text);
    } catch (error) {
        throw new Error(`생활안전지도 API 응답 오류: ${text.slice(0, 250)}`);
    }

    const resultCode =
        data?.response?.header?.resultCode ??
        data?.resultCode ??
        data?.header?.resultCode;

    if (
        resultCode !== undefined &&
        !['00', '0', '200', 0, 200].includes(resultCode)
    ) {
        const resultMessage =
            data?.response?.header?.resultMsg ??
            data?.resultMsg ??
            data?.header?.resultMsg ??
            'API 요청 실패';

        throw new Error(`생활안전지도 API 오류 ${resultCode}: ${resultMessage}`);
    }

    return data;
}

// 기상청 API 공통 요청
async function requestKma(endpoint, serviceKey, params = {}) {
    const url = new URL(
        `https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0/${endpoint}`
    );

    url.searchParams.set('serviceKey', getServiceKey(serviceKey));
    url.searchParams.set('pageNo', '1');
    url.searchParams.set('numOfRows', '1000');
    url.searchParams.set('dataType', 'JSON');

    Object.entries(params).forEach(([key, value]) => {
        url.searchParams.set(key, String(value));
    });

    const response = await fetch(url, {
        headers: {
            Accept: 'application/json'
        },
        signal: AbortSignal.timeout(15000)
    });

    const text = await response.text();

    if (!response.ok) {
        throw new Error(`기상청 API HTTP 오류: ${response.status}`);
    }

    let data;

    try {
        data = JSON.parse(text);
    } catch (error) {
        throw new Error(`기상청 API 응답 JSON 변환 실패: ${text.slice(0, 300)}`);
    }

    const header = data?.response?.header;

    if (
        header?.resultCode &&
        !['00', '0'].includes(String(header.resultCode))
    ) {
        throw new Error(
            `기상청 API 오류 ${header.resultCode}: ${header.resultMsg || '요청 실패'}`
        );
    }

    return data;
}

// 기상청 응답 데이터 목록 추출
function getKmaItems(data) {
    const items = data?.response?.body?.items?.item;

    if (!items) return [];

    return Array.isArray(items) ? items : [items];
}

// 위도·경도를 기상청 격자 좌표(nx, ny)로 변환
function convertToKmaGrid(latitude, longitude) {
    const RE = 6371.00877;
    const GRID = 5.0;
    const SLAT1 = 30.0;
    const SLAT2 = 60.0;
    const OLON = 126.0;
    const OLAT = 38.0;
    const XO = 43;
    const YO = 136;

    const DEGRAD = Math.PI / 180.0;

    const re = RE / GRID;
    const slat1 = SLAT1 * DEGRAD;
    const slat2 = SLAT2 * DEGRAD;
    const olon = OLON * DEGRAD;
    const olat = OLAT * DEGRAD;

    let sn = Math.tan(Math.PI * 0.25 + slat2 * 0.5) /
        Math.tan(Math.PI * 0.25 + slat1 * 0.5);

    sn = Math.log(Math.cos(slat1) / Math.cos(slat2)) / Math.log(sn);

    let sf = Math.tan(Math.PI * 0.25 + slat1 * 0.5);
    sf = Math.pow(sf, sn) * Math.cos(slat1) / sn;

    let ro = Math.tan(Math.PI * 0.25 + olat * 0.5);
    ro = re * sf / Math.pow(ro, sn);

    let ra = Math.tan(Math.PI * 0.25 + latitude * DEGRAD * 0.5);
    ra = re * sf / Math.pow(ra, sn);

    let theta = longitude * DEGRAD - olon;

    if (theta > Math.PI) theta -= 2.0 * Math.PI;
    if (theta < -Math.PI) theta += 2.0 * Math.PI;

    theta *= sn;

    const nx = Math.floor(
        ra * Math.sin(theta) + XO + 0.5
    );

    const ny = Math.floor(
        ro - ra * Math.cos(theta) + YO + 0.5
    );

    return { nx, ny };
}

// 한국 표준시 기준 날짜와 시간
function getKoreaDate() {
    return new Date(Date.now() + 9 * 60 * 60 * 1000);
}

function formatKmaDate(date) {
    const year = date.getUTCFullYear();
    const month = String(date.getUTCMonth() + 1).padStart(2, '0');
    const day = String(date.getUTCDate()).padStart(2, '0');

    return `${year}${month}${day}`;
}

function formatKmaTime(date) {
    return `${String(date.getUTCHours()).padStart(2, '0')}00`;
}

// 초단기실황은 매시 정각 자료이며 약 40분 이후 조회 가능
function getUltraSrtBaseTime() {
    const date = getKoreaDate();

    if (date.getUTCMinutes() < 40) {
        date.setUTCHours(date.getUTCHours() - 1);
    }

    return {
        base_date: formatKmaDate(date),
        base_time: formatKmaTime(date)
    };
}

// 단기예보 발표 시각 계산
function getVilageBaseTime() {
    const date = getKoreaDate();

    // 발표 직후 데이터가 준비되는 시간을 고려해 10분 전 기준
    date.setUTCMinutes(date.getUTCMinutes() - 10);

    const baseTimes = [23, 20, 17, 14, 11, 8, 5, 2];

    let selectedHour = baseTimes.find(
        hour => hour <= date.getUTCHours()
    );

    if (selectedHour === undefined) {
        date.setUTCDate(date.getUTCDate() - 1);
        selectedHour = 23;
    }

    date.setUTCHours(selectedHour, 0, 0, 0);

    return {
        base_date: formatKmaDate(date),
        base_time: formatKmaTime(date)
    };
}

// 예보 시간 문자열
function formatForecastTime(date, time) {
    if (!date || !time) return '';

    return `${date} ${time.slice(0, 2)}:${time.slice(2, 4)}`;
}

// API 응답에서 데이터 목록 추출 (생활안전지도용)
function getApiItems(data) {
    const candidates = [
        data?.response?.body?.items?.item,
        data?.response?.body?.items,
        data?.body?.items?.item,
        data?.body?.items,
        data?.items?.item,
        data?.items,
        data?.data?.items,
        data?.data,
        data?.result?.items,
        data?.result
    ];

    for (const item of candidates) {
        if (Array.isArray(item)) return item;

        if (item && typeof item === 'object') {
            return [item];
        }
    }

    return [];
}

// 현재 위치의 행정구역 조회
async function getLocationAddress(latitude, longitude) {
    const url = new URL('https://nominatim.openstreetmap.org/reverse');

    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('lat', latitude);
    url.searchParams.set('lon', longitude);
    url.searchParams.set('accept-language', 'ko');

    const response = await fetch(url, {
        headers: {
            'User-Agent': 'WALKABLE-University-Project/1.0',
            Accept: 'application/json'
        },
        signal: AbortSignal.timeout(10000)
    });

    if (!response.ok) {
        throw new Error('현재 위치의 행정구역을 확인하지 못했습니다.');
    }

    const data = await response.json();
    const address = data.address || {};

    const district =
        address.borough ||
        address.city_district ||
        address.county ||
        address.city ||
        address.town ||
        address.municipality ||
        address.suburb ||
        '';

    const province =
        address.state ||
        address.province ||
        address.region ||
        '';

    if (!district) {
        throw new Error('현재 위치의 시군구 정보를 찾을 수 없습니다.');
    }

    return {
        district: district.replace(/(시|군|구)$/, ''),
        province,
        fullDistrict: district
    };
}

// 현재 위치와 시군구 이름 비교
function findRegionItem(items, location, districtField, provinceField) {
    const district = location.district.replace(/(시|군|구)$/, '');

    let matched = items.find(item => {
        const name = String(item[districtField] || '')
            .replace(/(시|군|구)$/, '');

        return name === district;
    });

    if (matched) return matched;

    matched = items.find(item => {
        const name = String(item[districtField] || '');
        return name.includes(district) || district.includes(name);
    });

    return matched || null;
}

// 날씨 하늘 상태
function getSkyStatus(value) {
    const sky = String(value);

    const skyNames = {
        '1': '맑음',
        '3': '구름 많음',
        '4': '흐림'
    };

    return skyNames[sky] || '정보 없음';
}

// 강수 형태
function getPrecipitationStatus(value) {
    const precipitation = String(value);

    const names = {
        '0': '강수 없음',
        '1': '비',
        '2': '비 또는 눈',
        '3': '눈',
        '4': '소나기',
        '5': '빗방울',
        '6': '빗방울과 눈날림',
        '7': '눈날림'
    };

    return names[precipitation] || '정보 없음';
}

// 자외선 지수 등급
function getUvGrade(value) {
    const number = Number(value);

    if (!Number.isFinite(number)) {
        return '정보 없음';
    }

    if (number <= 2) return '낮음';
    if (number <= 5) return '보통';
    if (number <= 7) return '높음';
    if (number <= 10) return '매우 높음';

    return '위험';
}

// 도보 거리와 예상 시간 계산
function getWalkingInfo(straightDistance) {
    const walkingDistance = straightDistance * 1.3;

    const walkingMinutes = Math.max(
        1,
        Math.ceil((walkingDistance / 4) * 60)
    );

    return {
        walkingDistance: Number(walkingDistance.toFixed(2)),
        walkingMinutes
    };
}

// 시설 정보에서 화장실 유무 확인
function checkToilet(facilities) {
    const text = (facilities || '').toLowerCase();

    if (
        text.includes('화장실') ||
        text.includes('toilet') ||
        text.includes('restroom')
    ) {
        return '있음';
    }

    return '정보 없음';
}

// 공원 특징 만들기
function getParkAdvantages(park) {
    const advantages = [];
    const type = park.park_type || '';

    const facilityText = [
        park.sports_facilities,
        park.play_facilities,
        park.convenience_facilities,
        park.culture_facilities,
        park.other_facilities
    ].filter(Boolean).join(' ');

    if (type.includes('근린공원')) {
        advantages.push('동네에서 산책과 휴식을 즐기기 좋은 공원');
    } else if (type.includes('소공원')) {
        advantages.push('가볍게 들르기 좋은 작은 공원');
    } else if (type.includes('어린이공원')) {
        advantages.push('어린이 놀이시설을 이용하기 좋은 공원');
    } else if (type.includes('체육공원')) {
        advantages.push('운동과 야외활동을 즐기기 좋은 공원');
    } else if (type.includes('역사공원')) {
        advantages.push('역사·문화 공간을 함께 둘러보기 좋은 공원');
    } else if (type.includes('문화공원')) {
        advantages.push('문화와 휴식을 함께 즐기기 좋은 공원');
    } else {
        advantages.push('주변에서 가볍게 쉬어가기 좋은 공원');
    }

    if (facilityText.includes('운동') || facilityText.includes('체육')) {
        advantages.push('운동시설 이용 가능');
    }

    if (
        facilityText.includes('놀이') ||
        facilityText.includes('조합놀이대')
    ) {
        advantages.push('놀이시설이 있어 가족과 방문하기 좋음');
    }

    if (facilityText.includes('산책로')) {
        advantages.push('공원 내 산책로 이용 가능');
    }

    return [...new Set(advantages)];
}

// 숲길 입구 특징 만들기
function getTrailAdvantages(trail) {
    const advantages = ['숲길 산책을 즐기기 좋은 장소'];

    if (trail.length_km) {
        advantages.push(`숲길 길이 약 ${trail.length_km}km`);
    }

    if (trail.difficulty) {
        advantages.push(`난이도: ${trail.difficulty}`);
    }

    return advantages;
}

// 메인 페이지
app.get('/', (req, res) => {
    res.render('index');
});

// 최근 검색 결과 페이지
app.get('/recent', (req, res) => {
    res.render('recent');
});

// 현재 위치의 날씨 조회 (기상청 단기예보 조회서비스)
app.post('/api/weather', async (req, res) => {
    try {
        const latitude = Number(req.body.latitude);
        const longitude = Number(req.body.longitude);

        if (
            !Number.isFinite(latitude) ||
            !Number.isFinite(longitude) ||
            latitude < -90 ||
            latitude > 90 ||
            longitude < -180 ||
            longitude > 180
        ) {
            return res.status(400).json({
                success: false,
                message: '올바른 위치 정보가 필요합니다.'
            });
        }

        const serviceKey = process.env.WEATHER_SERVICE_KEY;

        if (!serviceKey) {
            throw new Error('WEATHER_SERVICE_KEY가 .env에 설정되지 않았습니다.');
        }

        // 위도·경도를 기상청 격자 좌표로 변환
        const { nx, ny } = convertToKmaGrid(latitude, longitude);

        // 초단기실황 발표 시각 계산
        const observationTime = getUltraSrtBaseTime();

        // 현재 기온, 습도, 강수량 등 조회
        const observationData = await requestKma(
            'getUltraSrtNcst',
            serviceKey,
            {
                ...observationTime,
                nx,
                ny
            }
        );

        const observationItems = getKmaItems(observationData);

        if (observationItems.length === 0) {
            throw new Error('기상청 초단기실황 자료가 없습니다.');
        }

        const observation = {};

        observationItems.forEach(item => {
            observation[item.category] = item.obsrValue;
        });

        // 단기예보 발표 시각 계산
        const forecastTime = getVilageBaseTime();

        // 하늘 상태, 강수확률 등 예보 조회
        let forecast = {};

        try {
            const forecastData = await requestKma(
                'getVilageFcst',
                serviceKey,
                {
                    ...forecastTime,
                    nx,
                    ny
                }
            );

            const forecastItems = getKmaItems(forecastData);

            const forecastMap = {};

            forecastItems.forEach(item => {
                const key = `${item.fcstDate}_${item.fcstTime}`;

                if (!forecastMap[key]) {
                    forecastMap[key] = {};
                }

                forecastMap[key][item.category] = item.fcstValue;
                forecastMap[key].fcstDate = item.fcstDate;
                forecastMap[key].fcstTime = item.fcstTime;
            });

            const forecastEntries = Object.values(forecastMap);

            const now = getKoreaDate();
            const nowDate = formatKmaDate(now);
            const nowHour = `${String(now.getUTCHours()).padStart(2, '0')}00`;

            forecast = forecastEntries.find(item => {
                return item.fcstDate === nowDate &&
                    item.fcstTime === nowHour;
            }) || forecastEntries.find(item => {
                return item.fcstDate >= nowDate;
            }) || {};
        } catch (forecastError) {
            console.error('단기예보 조회 참고 오류:', forecastError.message);
        }

        // 현재 위치의 행정구역 이름 조회
        let region = '';

        try {
            const location = await getLocationAddress(latitude, longitude);
            region = location.fullDistrict;
        } catch (locationError) {
            console.error('행정구역 조회 오류:', locationError.message);
        }

        res.json({
            success: true,
            region: region || `${nx}, ${ny} 격자`,
            temperature: observation.T1H ?? '-',
            humidity: observation.REH ?? '-',
            sky: getSkyStatus(forecast.SKY),
            precipitationProbability: forecast.POP ?? '-',
            precipitation: getPrecipitationStatus(
                observation.PTY ?? forecast.PTY
            ),
            rainfall: observation.RN1 ?? '-',
            forecastTime: formatForecastTime(
                forecast.fcstDate,
                forecast.fcstTime
            ),
            observedTime: `${observationTime.base_date} ${observationTime.base_time}`,
            grid: { nx, ny }
        });

    } catch (error) {
        console.error('날씨 조회 오류:', error);

        res.status(500).json({
            success: false,
            message: '날씨 정보를 불러오지 못했습니다.',
            detail: error.message
        });
    }
});

// 현재 위치의 자외선 지수 조회
app.post('/api/uv-index', async (req, res) => {
    try {
        const latitude = Number(req.body.latitude);
        const longitude = Number(req.body.longitude);

        if (
            !Number.isFinite(latitude) ||
            !Number.isFinite(longitude) ||
            latitude < -90 ||
            latitude > 90 ||
            longitude < -180 ||
            longitude > 180
        ) {
            return res.status(400).json({
                success: false,
                message: '올바른 위치 정보가 필요합니다.'
            });
        }

        const serviceKey = process.env.UV_SERVICE_KEY;

        if (!serviceKey) {
            throw new Error('UV_SERVICE_KEY가 .env에 설정되지 않았습니다.');
        }

        const location = await getLocationAddress(latitude, longitude);

        const data = await requestSafeMap(
            'IF_0113',
            serviceKey
        );

        const items = getApiItems(data);

        const uv = findRegionItem(
            items,
            location,
            'signgu_nm',
            'ctprvn_nm'
        );

        if (!uv) {
            throw new Error(`${location.fullDistrict} 자외선 자료를 찾을 수 없습니다.`);
        }

        const uvValue = uv.ulvry_index;

        res.json({
            success: true,
            province: uv.ctprvn_nm || location.province,
            region: uv.signgu_nm || location.fullDistrict,
            town: uv.emd_nm || '',
            value: uvValue ?? '-',
            grade: getUvGrade(uvValue),
            dataTime: uv.occrrnc_dt || ''
        });

    } catch (error) {
        console.error('자외선 조회 오류:', error);

        res.status(500).json({
            success: false,
            message: '자외선 정보를 불러오지 못했습니다.',
            detail: error.message
        });
    }
});

// 현재 위치 주변 공원·숲길 추천
app.post('/api/nearby-trails', async (req, res) => {
    try {
        const latitude = Number(req.body.latitude);
        const longitude = Number(req.body.longitude);

        if (
            !Number.isFinite(latitude) ||
            !Number.isFinite(longitude) ||
            latitude < -90 ||
            latitude > 90 ||
            longitude < -180 ||
            longitude > 180
        ) {
            return res.status(400).json({
                success: false,
                message: '올바른 위치 정보가 필요합니다.'
            });
        }

        const { pool } = await connectDB();

        const query = `
            WITH places AS (
                SELECT
                    'trail'::TEXT AS source_type,
                    '숲길'::TEXT AS type,
                    name,
                    COALESCE(
                        NULLIF(address, ''),
                        '주소 정보 없음'
                    ) AS address,
                    COALESCE(
                        NULLIF(description, ''),
                        '주변에서 이용할 수 있는 숲길 입구입니다.'
                    ) AS description,
                    latitude,
                    longitude,
                    length_km,
                    difficulty,
                    NULL::TEXT AS park_type,
                    NULL::TEXT AS sports_facilities,
                    NULL::TEXT AS play_facilities,
                    NULL::TEXT AS convenience_facilities,
                    NULL::TEXT AS culture_facilities,
                    NULL::TEXT AS other_facilities
                FROM trails
                WHERE latitude IS NOT NULL
                  AND longitude IS NOT NULL
                  AND latitude BETWEEN -90 AND 90
                  AND longitude BETWEEN -180 AND 180

                UNION ALL

                SELECT
                    'park'::TEXT AS source_type,
                    COALESCE(
                        NULLIF(park_type, ''),
                        '공원'
                    ) AS type,
                    name,
                    COALESCE(
                        NULLIF(road_address, ''),
                        NULLIF(parcel_address, ''),
                        '주소 정보 없음'
                    ) AS address,
                    '공원 종류와 등록된 시설 정보를 바탕으로 안내합니다.' AS description,
                    latitude,
                    longitude,
                    NULL::DOUBLE PRECISION AS length_km,
                    NULL::TEXT AS difficulty,
                    park_type,
                    sports_facilities,
                    play_facilities,
                    convenience_facilities,
                    culture_facilities,
                    other_facilities
                FROM parks
                WHERE latitude IS NOT NULL
                  AND longitude IS NOT NULL
                  AND latitude BETWEEN -90 AND 90
                  AND longitude BETWEEN -180 AND 180
            ),

            distances AS (
                SELECT
                    *,
                    6371 * 2 * ASIN(
                        SQRT(
                            LEAST(
                                1.0,
                                GREATEST(
                                    0.0,
                                    POWER(
                                        SIN(
                                            RADIANS(latitude - $1) / 2
                                        ),
                                        2
                                    ) +
                                    COS(RADIANS($1)) *
                                    COS(RADIANS(latitude)) *
                                    POWER(
                                        SIN(
                                            RADIANS(longitude - $2) / 2
                                        ),
                                        2
                                    )
                                )
                            )
                        )
                    ) AS distance
                FROM places
            )

            SELECT
                *,
                COUNT(*) OVER() AS total_count
            FROM distances
            ORDER BY distance ASC
            LIMIT 10
        `;

        const result = await pool.query(query, [
            latitude,
            longitude
        ]);

        const places = result.rows.map(place => {
            const distance = Number(place.distance);
            const walkingInfo = getWalkingInfo(distance);

            const facilities = [
                place.sports_facilities,
                place.play_facilities,
                place.convenience_facilities,
                place.culture_facilities,
                place.other_facilities
            ].filter(Boolean).join(', ');

            const isTrail = place.source_type === 'trail';

            return {
                type: place.type,
                name: place.name,
                address: place.address,
                description: place.description,

                distance: Number(distance.toFixed(2)),
                walkingDistance: walkingInfo.walkingDistance,
                walkingMinutes: walkingInfo.walkingMinutes,

                toilet: isTrail
                    ? '정보 없음'
                    : checkToilet(facilities),

                advantages: isTrail
                    ? getTrailAdvantages(place)
                    : getParkAdvantages(place),

                ...(isTrail
                    ? {
                        length: place.length_km,
                        difficulty: place.difficulty
                    }
                    : {
                        facilities:
                            facilities || '등록된 시설 정보 없음'
                    }),

                latitude: place.latitude,
                longitude: place.longitude
            };
        });

        const totalCount = result.rows.length > 0
            ? Number(result.rows[0].total_count)
            : 0;

        res.json({
            success: true,
            totalCount,
            places
        });

    } catch (error) {
        console.error('주변 장소 검색 오류:', error);

        res.status(500).json({
            success: false,
            message: '주변 장소를 불러오는 중 오류가 발생했습니다.'
        });
    }
});

// 로컬 환경에서만 서버 실행
async function startServer() {
    try {
        await connectDB();

        app.listen(PORT, () => {
            console.log(
                `WALKABLE 서버 실행 중: http://localhost:${PORT}`
            );
        });

    } catch (error) {
        console.error('서버 실행 실패:', error);
    }
}

if (require.main === module) {
    startServer();
}

module.exports = app;
