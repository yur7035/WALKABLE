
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

// 도보 거리와 예상 시간 계산
function getWalkingInfo(straightDistance) {
    // 실제 도로·보행로 경로가 아닌 추정값
    const walkingDistance = straightDistance * 1.3;

    // 평균 보행 속도 시속 4km 기준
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

    // 공원 종류에 따른 특징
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
        advantages.push('문화와 휴식을 함께 즐길 수 있는 공원');
    } else {
        advantages.push('주변에서 가볍게 쉬어가기 좋은 공원');
    }

    // 등록된 시설에 따른 특징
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

// 산책로 페이지
app.get('/trails', (req, res) => {
    res.render('trails');
});

// 현재 위치 주변 공원·숲길 추천
app.post('/api/nearby-trails', async (req, res) => {
    try {
        const latitude = Number(req.body.latitude);
        const longitude = Number(req.body.longitude);

        // 위치 정보 유효성 검사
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

        // Neon PostgreSQL 연결
        const { pool } = await connectDB();

        // 공원과 숲길을 통합하고 PostgreSQL에서 거리 계산
        const query = `
            WITH places AS (
                -- 숲길 입구 데이터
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

                -- 공원 데이터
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

        // 가까운 장소 10개 조회
        const result = await pool.query(query, [
            latitude,
            longitude
        ]);

        // 조회 결과 가공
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

        // 전체 검색 대상 개수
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

// Vercel에서는 Express 앱을 내보내서 실행
if (require.main === module) {
    startServer();
}

module.exports = app;
