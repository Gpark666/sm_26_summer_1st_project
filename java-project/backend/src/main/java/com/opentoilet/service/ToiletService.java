package com.opentoilet.service;

import com.opentoilet.dto.request.ToiletCreateRequest;
import com.opentoilet.dto.request.ToiletNearbyRequest;
import com.opentoilet.dto.response.ToiletDetailResponse;
import com.opentoilet.dto.response.ToiletReportResponse;
import com.opentoilet.dto.response.ToiletSummaryResponse;
import com.opentoilet.entity.Toilet;
import com.opentoilet.entity.enums.ApprovalStatus;
import com.opentoilet.entity.enums.SourceType;
import com.opentoilet.repository.ToiletReportRepository;
import com.opentoilet.repository.ToiletRepository;
import com.opentoilet.util.LocationUtils;
import com.opentoilet.util.TimeUtils;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.data.domain.Pageable;
import org.springframework.transaction.annotation.Transactional;

import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class ToiletService {

    // 완전히 일치하는 키워드만 지역 검색으로 처리한다. '아산리'나 '아산주유소'는 일반 검색이다.
    private static final Map<String, String> REGION_ALIASES = Map.ofEntries(
            Map.entry("서울", "서울특별시"), Map.entry("서울특별시", "서울특별시"),
            Map.entry("부산", "부산광역시"), Map.entry("부산광역시", "부산광역시"),
            Map.entry("대구", "대구광역시"), Map.entry("대구광역시", "대구광역시"),
            Map.entry("인천", "인천광역시"), Map.entry("인천광역시", "인천광역시"),
            Map.entry("광주", "광주광역시"), Map.entry("광주광역시", "광주광역시"),
            Map.entry("대전", "대전광역시"), Map.entry("대전광역시", "대전광역시"),
            Map.entry("울산", "울산광역시"), Map.entry("울산광역시", "울산광역시"),
            Map.entry("세종", "세종특별자치시"), Map.entry("세종특별자치시", "세종특별자치시"),
            Map.entry("아산", "아산시"), Map.entry("아산시", "아산시"),
            Map.entry("천안", "천안시"), Map.entry("천안시", "천안시"),
            Map.entry("평택", "평택시"), Map.entry("평택시", "평택시"),
            Map.entry("수원", "수원시"), Map.entry("수원시", "수원시"),
            Map.entry("용인", "용인시"), Map.entry("용인시", "용인시"),
            Map.entry("성남", "성남시"), Map.entry("성남시", "성남시"),
            Map.entry("고양", "고양시"), Map.entry("고양시", "고양시"),
            Map.entry("화성", "화성시"), Map.entry("화성시", "화성시"),
            Map.entry("청주", "청주시"), Map.entry("청주시", "청주시"),
            Map.entry("전주", "전주시"), Map.entry("전주시", "전주시"),
            Map.entry("포항", "포항시"), Map.entry("포항시", "포항시"),
            Map.entry("창원", "창원시"), Map.entry("창원시", "창원시"),
            Map.entry("제주", "제주시"), Map.entry("제주시", "제주시")
    );
    private static final Pattern ADMIN_REGION_PREFIX = Pattern.compile("^\\s*(\\S+)\\s+(\\S+)");
    private static final Map<String, String> SIDO_ALIASES = Map.ofEntries(
            Map.entry("충남", "충청남도"), Map.entry("충북", "충청북도"),
            Map.entry("경남", "경상남도"), Map.entry("경북", "경상북도"),
            Map.entry("전남", "전라남도"), Map.entry("전북", "전북특별자치도"),
            Map.entry("강원", "강원특별자치도"), Map.entry("경기", "경기도")
    );

    private final ToiletRepository toiletRepository;
    private final ToiletReportRepository toiletReportRepository;

    // 현재 위치 기반 주변 반경 내 화장실 탐색 및 필터링
    public List<ToiletSummaryResponse> findNearbyToilets(ToiletNearbyRequest request) {
        double userLat = request.getLat();
        double userLng = request.getLng();
        int rawRadius = request.getRadiusMeter() != null ? request.getRadiusMeter() : 500;
        int radiusMeter = Math.max(50, Math.min(rawRadius, 50000));

        double[] box = LocationUtils.getBoundingBox(userLat, userLng, radiusMeter);
        List<Toilet> candidates = toiletRepository.findWithinBoundingBox(box[0], box[1], box[2], box[3]);

        return candidates.stream()
                .filter(toilet -> toilet.getLatitude() != null && toilet.getLongitude() != null)
                .map(toilet -> {
                    int dist = LocationUtils.calculateDistanceMeter(userLat, userLng, toilet.getLatitude(), toilet.getLongitude());
                    boolean openNow = TimeUtils.isOpenNow(toilet.getIsOpen24h(), toilet.getOpenTimeInfo());
                    return new Object() {
                        final Toilet t = toilet;
                        final int distance = dist;
                        final boolean isOpen = openNow;
                    };
                })
                .filter(item -> item.distance <= radiusMeter)
                .filter(item -> !Boolean.TRUE.equals(request.getHasDisabled()) || Boolean.TRUE.equals(item.t.getHasDisabledToilet()))
                .filter(item -> !Boolean.TRUE.equals(request.getHasDiaper()) || Boolean.TRUE.equals(item.t.getHasDiaperTable()))
                .filter(item -> !Boolean.TRUE.equals(request.getHasTissue()) || Boolean.TRUE.equals(item.t.getHasTissue()))
                .filter(item -> !Boolean.TRUE.equals(request.getOnlyOpen()) || item.isOpen)
                .sorted(Comparator.comparingInt(item -> item.distance))
                .map(item -> ToiletSummaryResponse.from(item.t, item.distance, item.isOpen))
                .collect(Collectors.toList());
    }

    // 화장실 이름 또는 주소 키워드 검색
    public List<ToiletSummaryResponse> searchToilets(String keyword, Double userLat, Double userLng) {
        if (keyword == null || keyword.isBlank()) {
            return List.of();
        }

        String normalizedKeyword = keyword.trim().toLowerCase();
        String adminDistrict = REGION_ALIASES.get(normalizedKeyword);
        boolean isRegionalSearch = adminDistrict != null;
        List<Toilet> found;
        if (isRegionalSearch) {
            found = toiletRepository.searchByAddressKeyword(normalizedKeyword).stream()
                    .filter(toilet -> matchesRegionAddress(toilet.getAddress(), toilet.getLotAddress(), adminDistrict))
                    .collect(Collectors.toList());
        } else {
            // 일반 검색은 주소 검색 결과가 있더라도 시설명/분류 결과를 버리지 않도록 한 번에 조회한다.
            found = toiletRepository.searchByKeyword(normalizedKeyword);
        }

        return found.stream()
                .map(toilet -> {
                    Integer dist = null;
                    if (userLat != null && userLng != null && toilet.getLatitude() != null && toilet.getLongitude() != null) {
                        dist = LocationUtils.calculateDistanceMeter(userLat, userLng, toilet.getLatitude(), toilet.getLongitude());
                    }
                    boolean openNow = TimeUtils.isOpenNow(toilet.getIsOpen24h(), toilet.getOpenTimeInfo());
                    return ToiletSummaryResponse.from(toilet, dist, openNow);
                })
                .sorted((a, b) -> {
                    if (a.getDistanceMeter() != null && b.getDistanceMeter() != null) {
                        return Integer.compare(a.getDistanceMeter(), b.getDistanceMeter());
                    }
                    return 0;
                })
                .collect(Collectors.toList());
    }

    private boolean matchesRegionAddress(String address, String lotAddress, String adminDistrict) {
        String road = normalizeAddress(address);
        String lot = normalizeAddress(lotAddress);
        if (!addressStartsWithDistrict(road, adminDistrict) && !addressStartsWithDistrict(lot, adminDistrict)) {
            return false;
        }

        Optional<String> roadRegion = administrativeRegion(road);
        Optional<String> lotRegion = administrativeRegion(lot);
        return roadRegion.isEmpty() || lotRegion.isEmpty() || roadRegion.get().equals(lotRegion.get());
    }

    private boolean addressStartsWithDistrict(String address, String adminDistrict) {
        if (address.isBlank()) {
            return false;
        }
        String[] parts = address.split(" ");
        return java.util.Arrays.stream(parts).limit(2)
                .map(part -> SIDO_ALIASES.getOrDefault(part, part))
                .anyMatch(adminDistrict::equals);
    }

    private String normalizeAddress(String value) {
        return value == null ? "" : value.trim().replaceAll("\\s+", " ");
    }

    private Optional<String> administrativeRegion(String address) {
        Matcher matcher = ADMIN_REGION_PREFIX.matcher(address);
        if (!matcher.find()) {
            return Optional.empty();
        }
        String sido = SIDO_ALIASES.getOrDefault(matcher.group(1), matcher.group(1));
        String sigungu = matcher.group(2);
        if (!(sido.endsWith("도") || sido.endsWith("시"))
                || !(sigungu.endsWith("시") || sigungu.endsWith("군") || sigungu.endsWith("구"))) {
            return Optional.empty();
        }
        return Optional.of(SIDO_ALIASES.getOrDefault(sido, sido) + " " + sigungu);
    }

    // 좌표 누락 화장실 목록 조회 (승인된 데이터만)
    public List<Toilet> getMissingCoordinatesToiletsApproved(Pageable pageable) {
        return toiletRepository.findAllMissingCoordinatesApproved(pageable);
    }

    // 좌표 누락 통계 조회
    public Map<String, Long> getMissingCoordinatesStatistics() {
        Map<String, Long> stats = new HashMap<>();
        // 전체 누락 개수
        stats.put("total", toiletRepository.countMissingCoordinates());
        // PUBLIC_DATA별 누락 개수
        stats.put("publicData", toiletRepository.countMissingCoordinatesByPublicData());
        // USER_REGISTERED별 누락 개수
        stats.put("userRegistered", toiletRepository.countMissingCoordinatesByUserRegistered());
        // 승인상태별 누락 개수
        stats.put("approved", toiletRepository.countMissingCoordinatesByApproved());
        stats.put("pending", toiletRepository.countMissingCoordinatesByPending());
        stats.put("rejected", toiletRepository.countMissingCoordinatesByRejected());
        // 승인상태와 출처별 통계
        List<Object[]> statusSourceStats = toiletRepository.countMissingCoordinatesByStatusAndSource();
        for (Object[] row : statusSourceStats) {
            String status = (String) row[0];
            String source = (String) row[1];
            long count = (Long) row[2];
            String key = status + ":" + source;
            stats.put(key, count);
        }
        return stats;
    }

    // 좌표 보완 대상 선정 (USER_REGISTERED + APPROVED + NULL 좌표)
    public List<Toilet> getSupplementCandidates() {
        return toiletRepository.findAllMissingCoordinatesApproved();
    }

    // 좌표 보완 (주소를 위도경도로 변환하여 저장)
    @Transactional
    public boolean supplementCoordinate(Long id, String address, Double latitude, Double longitude) {
        Toilet toilet = toiletRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("화장실 ID를 찾을 수 없습니다: " + id));

        // 기존 좌표가 있는 경우 수정 금지
        if (toilet.getLatitude() != null || toilet.getLongitude() != null) {
            return false;
        }

        if (!toilet.fillMissingCoordinates(latitude, longitude)) {
            return false;
        }
        toiletRepository.save(toilet);
        return true;
    }

    // 특정 화장실 상세 조회 (최근 제보 5건 포함)
    public ToiletDetailResponse getToiletDetail(Long id, Double userLat, Double userLng) {
        Toilet toilet = toiletRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("해당 화장실을 찾을 수 없습니다. (id: " + id + ")"));

        // 승인되지 않은 화장실은 조회 불가 (승인 대기 중인 화장실은 조회 제한)
        if (toilet.getApprovalStatus() == ApprovalStatus.PENDING) {
            throw new IllegalArgumentException("해당 화장실은 승인 대기 중이며 조회할 수 없습니다. (id: " + id + ")");
        }

        Integer distanceMeter = null;
        if (userLat != null && userLng != null && toilet.getLatitude() != null && toilet.getLongitude() != null) {
            distanceMeter = LocationUtils.calculateDistanceMeter(userLat, userLng, toilet.getLatitude(), toilet.getLongitude());
        }

        boolean openNow = TimeUtils.isOpenNow(toilet.getIsOpen24h(), toilet.getOpenTimeInfo());

        List<ToiletReportResponse> recentReports = toiletReportRepository.findTop5ByToiletIdOrderByCreatedAtDesc(id)
                .stream()
                .map(ToiletReportResponse::from)
                .collect(Collectors.toList());

        return ToiletDetailResponse.of(toilet, distanceMeter, openNow, recentReports);
    }

    // 신규 화장실 등록
    @Transactional
    public Long createToilet(ToiletCreateRequest request) {
        Toilet toilet = Toilet.builder()
                .name(request.getName())
                .address(request.getAddress())
                .latitude(request.getLatitude())
                .longitude(request.getLongitude())
                .openTimeInfo(request.getOpenTimeInfo())
                .isOpen24h(request.getIsOpen24h())
                .doorLockCode(request.getDoorLockCode())
                .isUnisex(request.getIsUnisex())
                .hasDisabledToilet(request.getHasDisabledToilet())
                .hasDiaperTable(request.getHasDiaperTable())
                .hasTissue(request.getHasTissue())
                .sourceType(SourceType.USER_REGISTERED)
                .approvalStatus(ApprovalStatus.PENDING)
                .build();

        Toilet saved = toiletRepository.save(toilet);
        return saved.getId();
    }
}
