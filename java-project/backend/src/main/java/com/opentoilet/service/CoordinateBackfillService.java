package com.opentoilet.service;

import com.opentoilet.entity.Toilet;
import com.opentoilet.repository.ToiletRepository;
import com.opentoilet.service.AddressGeocoder.FailureReason;
import com.opentoilet.service.AddressGeocoder.GeocodeResult;
import com.opentoilet.service.AddressGeocoder.GeocodingException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.EnumMap;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

// 좌표 누락 화장실에 대해 소량 배치로 주소를 위도·경도로 보강하는 서비스
@Service
@RequiredArgsConstructor
@Slf4j
public class CoordinateBackfillService {

    public static final int DEFAULT_BATCH_SIZE = 50;
    public static final int MAX_BATCH_SIZE = 100;
    public static final long DEFAULT_DELAY_MS = 300L;
    public static final long MAX_DELAY_MS = 5000L;
    private final ToiletRepository toiletRepository;
    private final AddressGeocoder addressGeocoder;

    // 1차 표본에서 일치한 주소 쌍의 최대 편차(60.5m)에 여유를 둔 임시 기준.
    @Value("${naver.geocoding.max-address-distance-meters:75}")
    private double maxAddressPairDistanceMeters = 75.0;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.opentoilet.config.LocalDatabaseWriteGuard databaseWriteGuard;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private org.springframework.transaction.PlatformTransactionManager transactionManager;

    private final Map<String, GeocodeResult> recentAddressCache = new LinkedHashMap<>(128, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, GeocodeResult> eldest) {
            return size() > 2048;
        }
    };

    // 검색 결과 중 좌표가 없는 소수(최대 maxCount건)만 온디맨드 보강한다. (대량 호출 방지)
    public void enrichMissingUpTo(List<Toilet> toilets, int maxCount) {
        if (toilets == null || toilets.isEmpty() || maxCount <= 0) {
            return;
        }
        if (addressGeocoder instanceof NaverGeocodingClient naver && !naver.isConfigured()) {
            return;
        }
        if (databaseWriteGuard != null) {
            try {
                databaseWriteGuard.requireSafeLocalDatabase();
            } catch (IllegalStateException unsafeDatabase) {
                log.warn("On-demand coordinate enrichment skipped because the active database is not an allowed local database.");
                return;
            }
        }

        int attempted = 0;
        Map<String, GeocodeResult> addressCache = new HashMap<>();
        for (Toilet toilet : toilets) {
            if (attempted >= maxCount) {
                break;
            }
            if (toilet.getLatitude() != null || toilet.getLongitude() != null) {
                continue;
            }
            attempted++;
            try {
                GeocodeResult resolved = resolveCoordinates(toilet, addressCache).result();
                if (resolved.isMatched()) {
                    AddressGeocoder.Coordinates coords = resolved.coordinates();
                    if (storeMissingCoordinates(toilet, coords)) {
                        toilet.fillMissingCoordinates(coords.latitude(), coords.longitude());
                    }
                }
            } catch (RuntimeException e) {
                log.warn("온디맨드 좌표 보강 건너뜀 (id={})", toilet.getId());
            }
        }
    }

    // 건별 즉시 커밋을 위해 메서드 전체에 단일 @Transactional을 걸지 않는다.
    public BackfillResult backfillMissingCoordinates(int batchSize, long afterId, long delayMs) {
        if (databaseWriteGuard != null) databaseWriteGuard.requireSafeLocalDatabase();
        int safeBatchSize = Math.max(1, Math.min(batchSize, MAX_BATCH_SIZE));
        long safeAfterId = Math.max(0L, afterId);
        long safeDelayMs = Math.max(0L, Math.min(delayMs, MAX_DELAY_MS));

        List<Toilet> targets = toiletRepository.findMissingCoordinatesAfterId(
                safeAfterId, PageRequest.of(0, safeBatchSize));

        int attempted = 0;
        int updated = 0;
        int skippedAlreadyHasCoords = 0;
        int manualReview = 0;
        int failed = 0;
        long lastProcessedId = safeAfterId;
        String batchId = UUID.randomUUID().toString();
        List<String> failureSamples = new ArrayList<>();
        Map<FailureReason, Integer> failureCounts = new EnumMap<>(FailureReason.class);
        Map<String, GeocodeResult> addressCache = new HashMap<>();

        for (Toilet toilet : targets) {
            if (toilet.getLatitude() != null && toilet.getLongitude() != null) {
                skippedAlreadyHasCoords++;
                logBackfillDecision(batchId, toilet, "SKIPPED_COORDINATES_PRESENT", null, false, null,
                        toilet.getLatitude(), toilet.getLongitude(), toilet.getLatitude(), toilet.getLongitude());
                lastProcessedId = toilet.getId();
                continue;
            }
            if ((toilet.getLatitude() == null) != (toilet.getLongitude() == null)) {
                manualReview++;
                recordFailure(toilet.getId(), FailureReason.PARTIAL_COORDINATE_REQUIRES_REVIEW, failureCounts, failureSamples);
                logBackfillDecision(batchId, toilet, "MANUAL_PARTIAL_COORDINATE", null, false,
                        FailureReason.PARTIAL_COORDINATE_REQUIRES_REVIEW,
                        toilet.getLatitude(), toilet.getLongitude(), toilet.getLatitude(), toilet.getLongitude());
                lastProcessedId = toilet.getId();
                continue;
            }

            attempted++;
            Double beforeLatitude = toilet.getLatitude();
            Double beforeLongitude = toilet.getLongitude();
            GeocodeResult result;
            CoordinateResolution resolution;
            try {
                resolution = resolveCoordinates(toilet, addressCache);
                result = resolution.result();
            } catch (GeocodingException exception) {
                failed++;
                recordFailure(toilet.getId(), exception.reason(), failureCounts, failureSamples);
                logBackfillDecision(batchId, toilet, "FAILED_GEOCODING", null, false, exception.reason(),
                        beforeLatitude, beforeLongitude, beforeLatitude, beforeLongitude);
                // 인증, 제한, 네트워크/서버 오류는 현재 배치에서 더 호출하지 않는다.
                if (exception.reason() == FailureReason.AUTHENTICATION
                        || exception.reason() == FailureReason.RATE_LIMIT
                        || exception.reason() == FailureReason.NETWORK
                        || exception.reason() == FailureReason.API_ERROR) {
                    break; // lastProcessedId는 이전 완료 건을 가리켜 재개 시 현재 ID를 다시 포함한다.
                }
                lastProcessedId = toilet.getId();
                continue;
            }

            if (result.isMatched()) {
                AddressGeocoder.Coordinates coords = result.coordinates();
                boolean stored = storeMissingCoordinates(toilet, coords);
                if (stored) {
                    updated++;
                } else {
                    skippedAlreadyHasCoords++;
                }
                logBackfillDecision(batchId, toilet,
                        stored ? resolution.decision() : "SKIPPED_STALE_ADDRESS_OR_COORDINATE_STATE",
                        resolution.distanceMeters(), stored, null,
                        beforeLatitude, beforeLongitude,
                        stored ? Double.valueOf(coords.latitude()) : beforeLatitude,
                        stored ? Double.valueOf(coords.longitude()) : beforeLongitude);
            } else {
                recordFailure(toilet.getId(), result.failureReason(), failureCounts, failureSamples);
                if (requiresManualReview(result.failureReason())) manualReview++;
                else failed++;
                logBackfillDecision(batchId, toilet, resolution.decision(), resolution.distanceMeters(), false,
                        result.failureReason(), beforeLatitude, beforeLongitude, beforeLatitude, beforeLongitude);
            }
            if (toilet.getId() != null) {
                lastProcessedId = toilet.getId();
            }

            if (safeDelayMs > 0) {
                try {
                    Thread.sleep(safeDelayMs);
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                    log.warn("좌표 보강 배치 처리가 중단되었습니다. lastProcessedId={}", lastProcessedId);
                    break;
                }
            }
        }

        long remainingMissingCount = toiletRepository.countMissingCoordinates();
        return new BackfillResult(
                safeBatchSize,
                safeAfterId,
                lastProcessedId,
                attempted,
                updated,
                skippedAlreadyHasCoords,
                failed,
                manualReview,
                remainingMissingCount,
                failureSamples,
                failureCounts
        );
    }

    private CoordinateResolution resolveCoordinates(Toilet toilet, Map<String, GeocodeResult> cache) {
        String roadAddress = normalizeAddress(toilet.getAddress());
        String lotAddress = normalizeAddress(toilet.getLotAddress());
        boolean hasRoad = isUsableAddress(roadAddress);
        boolean hasLot = isUsableAddress(lotAddress);
        if (!hasRoad && !hasLot) {
            return new CoordinateResolution(GeocodeResult.failed(FailureReason.NO_ADDRESS), null, "FAILED_NO_ADDRESS");
        }
        if (hasRoad && hasLot && !addressKey(roadAddress).equals(addressKey(lotAddress))) {
            GeocodeResult road = geocodeAddress(roadAddress, false, cache);
            GeocodeResult lot = geocodeAddress(lotAddress, true, cache);
            if (!road.isMatched() || !lot.isMatched()) {
                return new CoordinateResolution(GeocodeResult.failed(FailureReason.ADDRESS_PAIR_REQUIRES_REVIEW),
                        null, "MANUAL_PAIR_RESULT_MISSING_OR_AMBIGUOUS");
            }
            String sourceRoadRegion = administrativeRegion(roadAddress);
            String sourceLotRegion = administrativeRegion(lotAddress);
            String resultRoadRegion = administrativeRegion(matchedAddressFor(roadAddress, road.coordinates()));
            String resultLotRegion = administrativeRegion(matchedAddressFor(lotAddress, lot.coordinates()));
            if (sourceRoadRegion.isEmpty() || !sourceRoadRegion.equals(sourceLotRegion)
                    || !sourceRoadRegion.equals(resultRoadRegion)
                    || !sourceRoadRegion.equals(resultLotRegion)) {
                return new CoordinateResolution(GeocodeResult.failed(FailureReason.ADDRESS_PAIR_REQUIRES_REVIEW),
                        null, "MANUAL_ADMINISTRATIVE_REGION_MISMATCH");
            }
            double distance = distanceMeters(road.coordinates(), lot.coordinates());
            if (!Double.isFinite(maxAddressPairDistanceMeters) || maxAddressPairDistanceMeters <= 0
                    || distance > maxAddressPairDistanceMeters) {
                return new CoordinateResolution(GeocodeResult.failed(FailureReason.ADDRESS_PAIR_REQUIRES_REVIEW),
                        distance, "MANUAL_ADDRESS_DISTANCE_EXCEEDED");
            }
            // 두 주소가 같은 행정구역·근접 위치로 검증되면 도로명 주소 좌표를 대표 좌표로 사용한다.
            return new CoordinateResolution(road, distance, "MATCHED_ADDRESS_PAIR");
        }

        String singleAddress = hasRoad ? roadAddress : lotAddress;
        boolean isLotAddress = parseRoadComponents(singleAddress) == null
                && parseParcelComponents(singleAddress) != null;
        GeocodeResult result = geocodeAddress(singleAddress, isLotAddress, cache);
        String decision = result.isMatched() ? "MATCHED_SINGLE_ADDRESS"
                : requiresManualReview(result.failureReason()) ? "MANUAL_SINGLE_ADDRESS_REVIEW" : "FAILED_SINGLE_ADDRESS";
        return new CoordinateResolution(result, null, decision);
    }

    private GeocodeResult geocodeAddress(String address, boolean lotAddress, Map<String, GeocodeResult> cache) {
        FailureReason lastFailure = FailureReason.NO_RESULT;
        List<String> variants = new ArrayList<>();
        variants.add(address);
        String simplified = stripAddressExtras(address);
        if (lotAddress) simplified = stripLotBuildingSuffix(simplified);
        if (isUsableAddress(simplified) && !addressKey(simplified).equals(addressKey(address))) variants.add(simplified);

        for (String variant : variants) {
            GeocodeResult result = geocodeCached(variant, cache);
            if (result.isMatched()) {
                if (addressComponentsMatch(address, result.coordinates())) return result;
                lastFailure = FailureReason.ADDRESS_MISMATCH;
                continue;
            }
            if (result.failureReason() == FailureReason.AMBIGUOUS_RESULT) return result;
            lastFailure = preferredFailure(lastFailure, result.failureReason());
        }
        return GeocodeResult.failed(lastFailure);
    }

    private boolean addressComponentsMatch(String sourceAddress, AddressGeocoder.Coordinates coordinates) {
        String sourceRegion = administrativeRegion(sourceAddress);
        if (sourceRegion.isEmpty()) return false;

        RoadComponents sourceRoad = parseRoadComponents(sourceAddress);
        if (sourceRoad != null) {
            String candidateAddress = firstNonBlank(coordinates.matchedRoadAddress(), coordinates.matchedAddress());
            RoadComponents candidateRoad = parseRoadComponents(candidateAddress);
            return candidateRoad != null
                    && sourceRegion.equals(administrativeRegion(candidateAddress))
                    && sourceRoad.equals(candidateRoad);
        }

        ParcelComponents sourceParcel = parseParcelComponents(sourceAddress);
        if (sourceParcel != null) {
            String candidateAddress = firstNonBlank(coordinates.matchedLotAddress(), coordinates.matchedAddress());
            ParcelComponents candidateParcel = parseParcelComponents(candidateAddress);
            return candidateParcel != null
                    && sourceRegion.equals(administrativeRegion(candidateAddress))
                    && sourceParcel.equals(candidateParcel);
        }
        return false;
    }

    private String matchedAddressFor(String sourceAddress, AddressGeocoder.Coordinates coordinates) {
        if (parseRoadComponents(sourceAddress) != null) {
            return firstNonBlank(coordinates.matchedRoadAddress(), coordinates.matchedAddress());
        }
        return firstNonBlank(coordinates.matchedLotAddress(), coordinates.matchedAddress());
    }

    private String firstNonBlank(String preferred, String fallback) {
        return preferred != null && !preferred.isBlank() ? preferred : fallback;
    }

    private RoadComponents parseRoadComponents(String address) {
        if (address == null) return null;
        String core = stripAddressExtras(address);
        Matcher matcher = Pattern.compile("^(.+?(?:대로|로|길)\\d*(?:번길)?)\\s+(지하\\s*)?(\\d+(?:-\\d+)?)(?:\\s+(?![\\d-])[^,]*)?$")
                .matcher(core);
        if (!matcher.matches()) return null;
        return new RoadComponents(addressKey(matcher.group(1)), matcher.group(3), matcher.group(2) != null);
    }

    private ParcelComponents parseParcelComponents(String address) {
        if (address == null) return null;
        String core = stripAddressExtras(address);
        Matcher matcher = Pattern.compile("^(.+?(?:읍|면|동|리|가))\\s+(산\\s*)?(\\d+)(?:-(\\d+))?(?:\\s+(?![\\d-])[^,]*)?$")
                .matcher(core);
        if (!matcher.matches()) return null;
        return new ParcelComponents(addressKey(matcher.group(1)), matcher.group(3),
                matcher.group(4) == null ? "" : matcher.group(4), matcher.group(2) != null);
    }

    private String stripLotBuildingSuffix(String address) {
        Matcher matcher = Pattern.compile("^(.+?(?:동|리)\\s+(?:산\\s*)?\\d+(?:-\\d+)?)").matcher(address);
        return matcher.find() ? matcher.group(1).trim() : address;
    }

    private String addressKey(String address) {
        return address == null ? "" : address.replaceAll("[\\s,·]", "").toLowerCase(java.util.Locale.ROOT);
    }

    private String administrativeRegion(String address) {
        if (address == null || address.isBlank()) return "";
        String[] parts = address.trim().split("\\s+");
        if (parts.length < 2) return "";
        if (parts[0].endsWith("특별자치시")
                && parts[1].matches(".*(?:읍|면|동|리)$")) return parts[0];
        String region = parts[0] + " " + parts[1];
        if (parts.length >= 3 && parts[1].endsWith("시") && parts[2].endsWith("구")) {
            region += " " + parts[2];
        }
        return region;
    }

    private double distanceMeters(AddressGeocoder.Coordinates first, AddressGeocoder.Coordinates second) {
        double earthRadiusMeters = 6_371_000.0;
        double phi1 = Math.toRadians(first.latitude());
        double phi2 = Math.toRadians(second.latitude());
        double deltaPhi = Math.toRadians(second.latitude() - first.latitude());
        double deltaLambda = Math.toRadians(second.longitude() - first.longitude());
        double a = Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2)
                + Math.cos(phi1) * Math.cos(phi2)
                * Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
        return 2 * earthRadiusMeters * Math.asin(Math.sqrt(a));
    }

    private boolean requiresManualReview(FailureReason reason) {
        return reason == FailureReason.PARTIAL_COORDINATE_REQUIRES_REVIEW
                || reason == FailureReason.AMBIGUOUS_RESULT
                || reason == FailureReason.ADDRESS_PAIR_REQUIRES_REVIEW
                || reason == FailureReason.ADDRESS_MISMATCH
                || reason == FailureReason.INVALID_COORDINATE;
    }

    private void logBackfillDecision(String batchId, Toilet toilet, String decision, Double distanceMeters,
                                     boolean saved, FailureReason reason,
                                     Double beforeLatitude, Double beforeLongitude,
                                     Double afterLatitude, Double afterLongitude) {
        log.info("Coordinate backfill batchId={} toiletId={} roadAddress={} lotAddress={} decision={} "
                        + "distanceMeters={} saved={} failureReason={} beforeLatitude={} beforeLongitude={} "
                        + "afterLatitude={} afterLongitude={}",
                batchId, toilet.getId(), toilet.getAddress(), toilet.getLotAddress(), decision,
                distanceMeters, saved, reason, beforeLatitude, beforeLongitude, afterLatitude, afterLongitude);
    }

    private synchronized GeocodeResult geocodeCached(String address, Map<String, GeocodeResult> cache) {
        String key = address.replaceAll("\\s+", "").toLowerCase(java.util.Locale.ROOT);
        GeocodeResult batchResult = cache.get(key);
        if (batchResult != null) return batchResult;
        GeocodeResult recentResult = recentAddressCache.get(key);
        if (recentResult == null) {
            recentResult = addressGeocoder.geocodeDetailed(address);
            recentAddressCache.put(key, recentResult);
        }
        cache.put(key, recentResult);
        return recentResult;
    }

    private FailureReason preferredFailure(FailureReason previous, FailureReason current) {
        if (current == null) return previous;
        if (current == FailureReason.INVALID_COORDINATE || current == FailureReason.ADDRESS_MISMATCH) return current;
        if (previous == FailureReason.INVALID_COORDINATE || previous == FailureReason.ADDRESS_MISMATCH) return previous;
        return current;
    }

    private boolean storeMissingCoordinates(Toilet queriedToilet, AddressGeocoder.Coordinates coordinates) {
        if (queriedToilet.getId() == null) {
            if (!queriedToilet.fillMissingCoordinates(coordinates.latitude(), coordinates.longitude())) return false;
            toiletRepository.save(queriedToilet);
            return true;
        }
        if (transactionManager == null) return false;
        org.springframework.transaction.support.TransactionTemplate tx =
                new org.springframework.transaction.support.TransactionTemplate(transactionManager);
        tx.setPropagationBehavior(org.springframework.transaction.TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        Boolean updated = tx.execute(status -> toiletRepository.findByIdForUpdate(queriedToilet.getId())
                .map(entity -> {
                    if (!sameGeocodingSource(queriedToilet, entity)) return false;
                    if (!entity.canFillMissingCoordinates(coordinates.latitude(), coordinates.longitude())) return false;
                    return toiletRepository.updateCoordinatesIfMissing(
                            entity.getId(), coordinates.latitude(), coordinates.longitude()) == 1;
                }).orElse(false));
        return Boolean.TRUE.equals(updated);
    }

    private boolean sameGeocodingSource(Toilet expected, Toilet current) {
        return Objects.equals(expected.getName(), current.getName())
                && Objects.equals(expected.getAddress(), current.getAddress())
                && Objects.equals(expected.getLotAddress(), current.getLotAddress())
                && Objects.equals(expected.getSourceType(), current.getSourceType());
    }

    private void recordFailure(Long id, FailureReason reason, Map<FailureReason, Integer> counts, List<String> samples) {
        FailureReason safeReason = reason == null ? FailureReason.API_ERROR : reason;
        counts.merge(safeReason, 1, Integer::sum);
        if (samples.size() < MAX_BATCH_SIZE) samples.add("id=" + id + ", reason=" + safeReason);
    }

    private String stripAddressExtras(String address) {
        return address.replaceAll("\\s*\\([^)]*\\)", "").split(",")[0].trim();
    }

    private String normalizeAddress(String value) {
        return value == null ? "" : value.trim();
    }

    private boolean isUsableAddress(String address) {
        if (address.length() < 4) {
            return false;
        }
        String normalized = address.replaceAll("\\s+", "").toLowerCase(java.util.Locale.ROOT);
        if (List.of("상세주소미기재", "주소미기재", "미기재", "주소없음", "해당없음", "없음").contains(normalized)) {
            return false;
        }
        // 숫자나 기호만으로 이루어진 불완전 주소는 API 호출을 건너뛴다.
        return address.chars().anyMatch(Character::isLetter);
    }

    private record CoordinateResolution(GeocodeResult result, Double distanceMeters, String decision) { }
    private record RoadComponents(String roadName, String buildingNumber, boolean underground) { }
    private record ParcelComponents(String locality, String mainNumber, String subNumber, boolean mountain) { }

    public record BackfillResult(
            int requestedBatchSize,
            long startAfterId,
            long lastProcessedId,
            int attempted,
            int updated,
            int skippedAlreadyHasCoords,
            int failed,
            int manualReviewCount,
            long remainingMissingCount,
            List<String> failureSamples,
            Map<FailureReason, Integer> failureCounts
    ) {
    }
}
