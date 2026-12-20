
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

// 두 위치 사이의 직선거리 계산 (km)
function calculateDistance(lat1, lon1, lat2, lon2) {
    const R = 6371;
    const toRad = degree => degree * Math.PI / 180;

    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);

    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(lat1)) *
        Math.cos(toRad(lat2)) *
        Math.sin(dLon / 2) ** 2;

    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    return R * c;
}

// DB 조회 결과를 객체 배열로 변환
function convertRows(result) {
    if (!result || result.length === 0) {
        return [];
    }

    const columns = result[0].columns;

    return result[0].values.map(row => {
        const item = {};

        columns.forEach((column, index) => {
            item[column] = row[index];
        });

        return item;
    });
}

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

    if (text.includes('화장실') || text.includes('toilet') || text.includes('restroom')) {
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

        const { db } = await connectDB();

        let places = [];

        // 숲길 입구 데이터 조회
        const trailResult = db.exec(`
            SELECT
                name,
                address,
                latitude,
                longitude,
                length_km,
                difficulty,
                description
            FROM trails
        `);

        const trails = convertRows(trailResult);

        for (const trail of trails) {
            const distance = calculateDistance(
                latitude,
                longitude,
                Number(trail.latitude),
                Number(trail.longitude)
            );

            const walkingInfo = getWalkingInfo(distance);

            places.push({
                type: '숲길',
                name: trail.name,
                address: trail.address || '주소 정보 없음',
                description: trail.description || '주변에서 이용할 수 있는 숲길 입구입니다.',
                distance: Number(distance.toFixed(2)),
                walkingDistance: walkingInfo.walkingDistance,
                walkingMinutes: walkingInfo.walkingMinutes,
                toilet: '정보 없음',
                advantages: getTrailAdvantages(trail),
                length: trail.length_km,
                difficulty: trail.difficulty,
                latitude: trail.latitude,
                longitude: trail.longitude
            });
        }

        // 공원 테이블 존재 여부 확인
        const tableCheck = db.exec(`
            SELECT name
            FROM sqlite_master
            WHERE type = 'table' AND name = 'parks'
        `);

        // 공원 데이터 조회
        if (tableCheck.length > 0 && tableCheck[0].values.length > 0) {
            const parkResult = db.exec(`
                SELECT
                    name,
                    park_type,
                    road_address,
                    parcel_address,
                    latitude,
                    longitude,
                    sports_facilities,
                    play_facilities,
                    convenience_facilities,
                    culture_facilities,
                    other_facilities
                FROM parks
            `);

            const parks = convertRows(parkResult);

            for (const park of parks) {
                const distance = calculateDistance(
                    latitude,
                    longitude,
                    Number(park.latitude),
                    Number(park.longitude)
                );

                const walkingInfo = getWalkingInfo(distance);

                const facilities = [
                    park.sports_facilities,
                    park.play_facilities,
                    park.convenience_facilities,
                    park.culture_facilities,
                    park.other_facilities
                ].filter(Boolean).join(', ');

                places.push({
                    type: park.park_type || '공원',
                    name: park.name,
                    address:
                        park.road_address ||
                        park.parcel_address ||
                        '주소 정보 없음',
                    description: '공원 종류와 등록된 시설 정보를 바탕으로 안내합니다.',
                    distance: Number(distance.toFixed(2)),
                    walkingDistance: walkingInfo.walkingDistance,
                    walkingMinutes: walkingInfo.walkingMinutes,
                    toilet: checkToilet(facilities),
                    advantages: getParkAdvantages(park),
                    facilities: facilities || '등록된 시설 정보 없음',
                    latitude: park.latitude,
                    longitude: park.longitude
                });
            }
        }

        // 가까운 장소부터 정렬
        places.sort((a, b) => a.distance - b.distance);

        // 가까운 장소 10개 전달
        const recommendedPlaces = places.slice(0, 10);

        res.json({
            success: true,
            totalCount: places.length,
            places: recommendedPlaces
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
            console.log(`WALKABLE 서버 실행 중: http://localhost:${PORT}`);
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
