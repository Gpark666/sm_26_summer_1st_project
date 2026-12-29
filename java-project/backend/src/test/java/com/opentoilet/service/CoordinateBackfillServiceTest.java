package com.opentoilet.service;

import com.opentoilet.entity.Toilet;
import com.opentoilet.entity.enums.SourceType;
import com.opentoilet.repository.ToiletRepository;
import com.opentoilet.service.AddressGeocoder.Coordinates;
import com.opentoilet.service.AddressGeocoder.FailureReason;
import com.opentoilet.service.AddressGeocoder.GeocodeResult;
import com.opentoilet.service.CoordinateBackfillService.BackfillResult;
import com.opentoilet.service.AddressGeocoder;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.PageRequest;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionStatus;

import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class CoordinateBackfillServiceTest {

    @Mock
    private ToiletRepository toiletRepository;

    @Test
    void backfillResolvesValidAddressesAndSkipsInvalidOrExisting() {
        // 1. 도로명 주소 변환 성공 대상
        Toilet roadSuccess = Toilet.builder()
                .name("테스트 화장실 A")
                .address("충청남도 아산시 탕정면 선문로221번길 70")
                .sourceType(SourceType.PUBLIC_DATA)
                .build();

        // 2. 도로명 실패 후 지번 주소로 변환 성공 대상
        Toilet lotSuccess = Toilet.builder()
                .name("테스트 화장실 B")
                .address("상세주소 미기재")
                .lotAddress("충청남도 아산시 탕정면 갈산리 100")
                .sourceType(SourceType.PUBLIC_DATA)
                .build();

        // 3. 변환 실패 대상 (임의 좌표를 부여하지 않아야 함)
        Toilet unresolvable = Toilet.builder()
                .id(12L)
                .name("테스트 화장실 C")
                .address("123")
                .sourceType(SourceType.PUBLIC_DATA)
                .build();

        // 4. 이미 좌표가 존재하는 대상 (덮어쓰기 금지)
        Toilet alreadyHasCoords = Toilet.builder()
                .id(13L)
                .name("테스트 화장실 D")
                .address("서울특별시 중구 세종대로 110")
                .latitude(37.5665)
                .longitude(126.9780)
                .sourceType(SourceType.PUBLIC_DATA)
                .build();

        AddressGeocoder stubGeocoder = new AddressGeocoder() {
            @Override
            public Optional<Coordinates> geocode(String address) {
                GeocodeResult result = geocodeDetailed(address);
                return result.coordinates() == null ? Optional.empty() : Optional.of(result.coordinates());
            }

            @Override
            public GeocodeResult geocodeDetailed(String address) {
                return switch (address) {
                    case "충청남도 아산시 탕정면 선문로221번길 70" -> GeocodeResult.matched(
                            new Coordinates(36.7988, 127.0750, address, address, null));
                    case "충청남도 아산시 탕정면 갈산리 100" -> GeocodeResult.matched(
                            new Coordinates(36.7995, 127.0760, address, null, address));
                    default -> GeocodeResult.failed(FailureReason.NO_RESULT);
                };
            }
        };

        when(toiletRepository.findMissingCoordinatesAfterId(0L, PageRequest.of(0, 10)))
                .thenReturn(List.of(roadSuccess, lotSuccess, unresolvable, alreadyHasCoords));
        when(toiletRepository.countMissingCoordinates()).thenReturn(1L);

        CoordinateBackfillService service = new CoordinateBackfillService(toiletRepository, stubGeocoder);
        BackfillResult result = service.backfillMissingCoordinates(10, 0L, 0L);

        assertThat(result.attempted()).isEqualTo(3);
        assertThat(result.updated()).isEqualTo(2);
        assertThat(result.skippedAlreadyHasCoords()).isEqualTo(1);
        assertThat(result.failed()).isEqualTo(1);
        assertThat(result.lastProcessedId()).isEqualTo(13L);
        assertThat(result.remainingMissingCount()).isEqualTo(1L);

        // 성공 건은 실제 좌표가 저장됨
        assertThat(roadSuccess.getLatitude()).isEqualTo(36.7988);
        assertThat(roadSuccess.getLongitude()).isEqualTo(127.0750);
        assertThat(lotSuccess.getLatitude()).isEqualTo(36.7995);
        assertThat(lotSuccess.getLongitude()).isEqualTo(127.0760);

        // 실패 건은 null 유지 (임의 좌표 미부여)
        assertThat(unresolvable.getLatitude()).isNull();
        assertThat(unresolvable.getLongitude()).isNull();

        // 기존 좌표 건은 그대로 유지
        assertThat(alreadyHasCoords.getLatitude()).isEqualTo(37.5665);
        assertThat(alreadyHasCoords.getLongitude()).isEqualTo(126.9780);

        verify(toiletRepository, times(2)).save(any(Toilet.class));
    }

    @Test
    void pairOfAddressComponentsWithinThresholdCanBeSaved() {
        Toilet target = Toilet.builder()
                .name("주소 쌍 검증 화장실")
                .address("충청남도 아산시 탕정면 선문로221번길 70")
                .lotAddress("충청남도 아산시 탕정면 갈산리 100")
                .sourceType(SourceType.PUBLIC_DATA)
                .build();
        AddressGeocoder geocoder = pairedGeocoder(36.7988, 127.0750, 36.7989, 127.0750);
        when(toiletRepository.findMissingCoordinatesAfterId(0L, PageRequest.of(0, 10)))
                .thenReturn(List.of(target));
        when(toiletRepository.countMissingCoordinates()).thenReturn(0L);

        CoordinateBackfillService service = new CoordinateBackfillService(toiletRepository, geocoder);
        BackfillResult result = service.backfillMissingCoordinates(10, 0L, 0L);

        assertThat(result.updated()).isEqualTo(1);
        assertThat(result.manualReviewCount()).isZero();
        assertThat(target.getLatitude()).isEqualTo(36.7988);
        assertThat(target.getLongitude()).isEqualTo(127.0750);
    }

    @Test
    void addressPairBeyondSeventyFiveMetersRequiresManualReview() {
        Toilet target = Toilet.builder()
                .name("거리 보류 화장실")
                .address("충청남도 아산시 탕정면 선문로221번길 70")
                .lotAddress("충청남도 아산시 탕정면 갈산리 100")
                .sourceType(SourceType.PUBLIC_DATA)
                .build();
        AddressGeocoder geocoder = pairedGeocoder(36.7988, 127.0750, 36.8000, 127.0750);
        when(toiletRepository.findMissingCoordinatesAfterId(0L, PageRequest.of(0, 10)))
                .thenReturn(List.of(target));
        when(toiletRepository.countMissingCoordinates()).thenReturn(1L);

        CoordinateBackfillService service = new CoordinateBackfillService(toiletRepository, geocoder);
        BackfillResult result = service.backfillMissingCoordinates(10, 0L, 0L);

        assertThat(result.updated()).isZero();
        assertThat(result.manualReviewCount()).isEqualTo(1);
        assertThat(target.getLatitude()).isNull();
        assertThat(target.getLongitude()).isNull();
        verify(toiletRepository, never()).save(any(Toilet.class));
    }

    @Test
    void addressPairWithAdministrativeRegionMismatchRequiresManualReview() {
        Toilet target = Toilet.builder()
                .name("행정구역 불일치 화장실")
                .address("충청남도 아산시 탕정면 선문로221번길 70")
                .lotAddress("충청남도 천안시 동남구 선문로 70")
                .sourceType(SourceType.PUBLIC_DATA)
                .build();
        AddressGeocoder geocoder = new AddressGeocoder() {
            @Override
            public Optional<Coordinates> geocode(String query) {
                return Optional.empty();
            }

            @Override
            public GeocodeResult geocodeDetailed(String query) {
                if (query.equals("충청남도 아산시 탕정면 선문로221번길 70")) {
                    return GeocodeResult.matched(new Coordinates(36.7988, 127.0750, query, query,
                            "충청남도 천안시 동남구 선문로 70"));
                }
                if (query.equals("충청남도 천안시 동남구 선문로 70")) {
                    return GeocodeResult.matched(new Coordinates(36.7989, 127.0750, query, query, null));
                }
                return GeocodeResult.failed(FailureReason.NO_RESULT);
            }
        };
        when(toiletRepository.findMissingCoordinatesAfterId(0L, PageRequest.of(0, 10)))
                .thenReturn(List.of(target));
        when(toiletRepository.countMissingCoordinates()).thenReturn(1L);

        BackfillResult result = new CoordinateBackfillService(toiletRepository, geocoder)
                .backfillMissingCoordinates(10, 0L, 0L);

        assertThat(result.manualReviewCount()).isEqualTo(1);
        assertThat(target.getLatitude()).isNull();
        verify(toiletRepository, never()).save(any(Toilet.class));
    }

    @Test
    void multipleGeocodingCandidatesRequireManualReview() {
        Toilet target = Toilet.builder()
                .name("복수 후보 화장실")
                .address("서울특별시 용산구 이촌로 318")
                .sourceType(SourceType.PUBLIC_DATA)
                .build();
        AddressGeocoder geocoder = new AddressGeocoder() {
            @Override
            public Optional<Coordinates> geocode(String query) {
                return Optional.empty();
            }

            @Override
            public GeocodeResult geocodeDetailed(String query) {
                return GeocodeResult.failed(FailureReason.AMBIGUOUS_RESULT);
            }
        };
        when(toiletRepository.findMissingCoordinatesAfterId(0L, PageRequest.of(0, 10)))
                .thenReturn(List.of(target));
        when(toiletRepository.countMissingCoordinates()).thenReturn(1L);

        BackfillResult result = new CoordinateBackfillService(toiletRepository, geocoder)
                .backfillMissingCoordinates(10, 0L, 0L);

        assertThat(result.manualReviewCount()).isEqualTo(1);
        assertThat(result.failureCounts()).containsEntry(FailureReason.AMBIGUOUS_RESULT, 1);
        verify(toiletRepository, never()).save(any(Toilet.class));
    }

    @Test
    void existingRowUsesCoordinateOnlyConditionalUpdate() {
        String address = "서울특별시 용산구 이촌로 318";
        Toilet target = Toilet.builder()
                .id(20L)
                .name("기존 화장실")
                .address(address)
                .sourceType(SourceType.PUBLIC_DATA)
                .build();
        AddressGeocoder geocoder = new AddressGeocoder() {
            @Override
            public Optional<Coordinates> geocode(String query) {
                return geocodeDetailed(query).coordinates() == null
                        ? Optional.empty() : Optional.of(geocodeDetailed(query).coordinates());
            }

            @Override
            public GeocodeResult geocodeDetailed(String query) {
                return GeocodeResult.matched(new Coordinates(37.5176798, 126.98273,
                        address, address, null));
            }
        };
        PlatformTransactionManager tx = mock(PlatformTransactionManager.class);
        when(tx.getTransaction(any())).thenReturn(mock(TransactionStatus.class));
        when(toiletRepository.findMissingCoordinatesAfterId(0L, PageRequest.of(0, 10)))
                .thenReturn(List.of(target));
        when(toiletRepository.findByIdForUpdate(20L)).thenReturn(Optional.of(target));
        when(toiletRepository.updateCoordinatesIfMissing(20L, 37.5176798, 126.98273)).thenReturn(1);
        when(toiletRepository.countMissingCoordinates()).thenReturn(0L);

        CoordinateBackfillService service = new CoordinateBackfillService(toiletRepository, geocoder);
        ReflectionTestUtils.setField(service, "transactionManager", tx);
        BackfillResult result = service.backfillMissingCoordinates(10, 0L, 0L);

        assertThat(result.updated()).isEqualTo(1);
        verify(toiletRepository).updateCoordinatesIfMissing(20L, 37.5176798, 126.98273);
        verify(toiletRepository, never()).save(any(Toilet.class));
    }

    @Test
    void changedAddressBeforeSaveRejectsCoordinateUpdate() {
        Toilet queried = Toilet.builder()
                .id(21L)
                .name("기존 화장실")
                .address("서울특별시 용산구 이촌로 318")
                .sourceType(SourceType.PUBLIC_DATA)
                .build();
        Toilet changed = Toilet.builder()
                .id(21L)
                .name("기존 화장실")
                .address("서울특별시 용산구 이촌로 320")
                .sourceType(SourceType.PUBLIC_DATA)
                .build();
        AddressGeocoder geocoder = new AddressGeocoder() {
            @Override
            public Optional<Coordinates> geocode(String query) {
                return Optional.empty();
            }

            @Override
            public GeocodeResult geocodeDetailed(String query) {
                return GeocodeResult.matched(new Coordinates(37.5176798, 126.98273,
                        query, query, null));
            }
        };
        PlatformTransactionManager tx = mock(PlatformTransactionManager.class);
        when(tx.getTransaction(any())).thenReturn(mock(TransactionStatus.class));
        when(toiletRepository.findMissingCoordinatesAfterId(0L, PageRequest.of(0, 10)))
                .thenReturn(List.of(queried));
        when(toiletRepository.findByIdForUpdate(21L)).thenReturn(Optional.of(changed));
        when(toiletRepository.countMissingCoordinates()).thenReturn(1L);
        CoordinateBackfillService service = new CoordinateBackfillService(toiletRepository, geocoder);
        ReflectionTestUtils.setField(service, "transactionManager", tx);

        BackfillResult result = service.backfillMissingCoordinates(10, 0L, 0L);

        assertThat(result.updated()).isZero();
        assertThat(result.skippedAlreadyHasCoords()).isEqualTo(1);
        verify(toiletRepository, never()).updateCoordinatesIfMissing(any(), any(), any());
    }

    private AddressGeocoder pairedGeocoder(double roadLat, double roadLng, double lotLat, double lotLng) {
        return new AddressGeocoder() {
            @Override
            public Optional<Coordinates> geocode(String address) {
                GeocodeResult result = geocodeDetailed(address);
                return result.coordinates() == null ? Optional.empty() : Optional.of(result.coordinates());
            }

            @Override
            public GeocodeResult geocodeDetailed(String address) {
                if (address.equals("충청남도 아산시 탕정면 선문로221번길 70")) {
                    return GeocodeResult.matched(new Coordinates(roadLat, roadLng, address, address,
                            "충청남도 아산시 탕정면 갈산리 100"));
                }
                if (address.equals("충청남도 아산시 탕정면 갈산리 100")) {
                    return GeocodeResult.matched(new Coordinates(lotLat, lotLng, address,
                            "충청남도 아산시 탕정면 선문로221번길 70", address));
                }
                return GeocodeResult.failed(FailureReason.NO_RESULT);
            }
        };
    }
}
