package com.opentoilet.service;

import com.opentoilet.dto.request.ToiletNearbyRequest;
import com.opentoilet.dto.response.ToiletSummaryResponse;
import com.opentoilet.entity.Toilet;
import com.opentoilet.entity.enums.HygieneStatus;
import com.opentoilet.entity.enums.SourceType;
import com.opentoilet.repository.ToiletReportRepository;
import com.opentoilet.repository.ToiletRepository;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.anyDouble;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.BDDMockito.given;

// ToiletService 핵심 비즈니스 로직 단위 테스트
@ExtendWith(MockitoExtension.class)
class ToiletServiceTest {

    @Mock
    private ToiletRepository toiletRepository;

    @Mock
    private ToiletReportRepository toiletReportRepository;

    @InjectMocks
    private ToiletService toiletService;

    @Test
    @DisplayName("주변 화장실 검색 시 사용자로부터 가장 가까운 거리순으로 정렬되어 반환되어야 한다")
    void findNearbyToiletsSortedByDistance() {
        // Given: 사용자 위치 (선문대학교 정문)
        double userLat = 36.797000;
        double userLng = 127.075000;

        // 가까운 화장실 A (약 190m)
        Toilet toiletNear = Toilet.builder()
                .id(1L)
                .name("가까운 화장실 A")
                .address("아산시 탕정면")
                .latitude(36.798700)
                .longitude(127.075100)
                .isOpen24h(true)
                .hasTissue(true)
                .hygieneStatus(HygieneStatus.CLEAN)
                .sourceType(SourceType.PUBLIC_DATA)
                .build();

        // 먼 화장실 B (약 800m)
        Toilet toiletFar = Toilet.builder()
                .id(2L)
                .name("먼 화장실 B")
                .address("아산시 탕정면")
                .latitude(36.804000)
                .longitude(127.075100)
                .isOpen24h(true)
                .hasTissue(true)
                .hygieneStatus(HygieneStatus.CLEAN)
                .sourceType(SourceType.PUBLIC_DATA)
                .build();

        // Repository 모킹 (사각 영역 쿼리 결과로 두 화장실 반환)
        given(toiletRepository.findWithinBoundingBox(anyDouble(), anyDouble(), anyDouble(), anyDouble()))
                .willReturn(List.of(toiletFar, toiletNear));

        ToiletNearbyRequest request = new ToiletNearbyRequest();
        request.setLat(userLat);
        request.setLng(userLng);
        request.setRadiusMeter(1000); // 1km 반경

        // When: 주변 검색 호출
        List<ToiletSummaryResponse> results = toiletService.findNearbyToilets(request);

        // Then: 거리가 가까운 A가 먼저 나와야 함
        assertEquals(2, results.size());
        assertEquals("가까운 화장실 A", results.get(0).getName());
        assertEquals("먼 화장실 B", results.get(1).getName());
        assertTrue(results.get(0).getDistanceMeter() < results.get(1).getDistanceMeter());
    }

    @Test
    @DisplayName("장애인 화장실 필터 적용 시 장애인 시설이 있는 화장실만 필터링되어야 한다")
    void findNearbyToiletsFilterDisabled() {
        double userLat = 36.797000;
        double userLng = 127.075000;

        Toilet normalToilet = Toilet.builder()
                .id(1L)
                .name("일반 화장실")
                .address("아산시")
                .latitude(36.797500)
                .longitude(127.075000)
                .hasDisabledToilet(false)
                .isOpen24h(true)
                .sourceType(SourceType.PUBLIC_DATA)
                .build();

        Toilet disabledToilet = Toilet.builder()
                .id(2L)
                .name("장애인 전용 구비 화장실")
                .address("아산시")
                .latitude(36.798000)
                .longitude(127.075000)
                .hasDisabledToilet(true)
                .isOpen24h(true)
                .sourceType(SourceType.PUBLIC_DATA)
                .build();

        given(toiletRepository.findWithinBoundingBox(anyDouble(), anyDouble(), anyDouble(), anyDouble()))
                .willReturn(List.of(normalToilet, disabledToilet));

        ToiletNearbyRequest request = new ToiletNearbyRequest();
        request.setLat(userLat);
        request.setLng(userLng);
        request.setRadiusMeter(1000);
        request.setHasDisabled(true); // 장애인 화장실 필터 ON

        // When
        List<ToiletSummaryResponse> results = toiletService.findNearbyToilets(request);

        // Then: 장애인 화장실만 1건 조회되어야 함
        assertEquals(1, results.size());
        assertEquals("장애인 전용 구비 화장실", results.get(0).getName());
    }

    @Test
    @DisplayName("주소에 지역명이 일치하면 시설명에만 같은 단어가 있는 타 지역 결과를 제외한다")
    void searchPrefersAddressMatchesForRegionKeywords() {
        Toilet asan = Toilet.builder()
                .id(10L).name("중앙 공중화장실").address("충청남도 아산시 온천동")
                .sourceType(SourceType.PUBLIC_DATA).build();
        given(toiletRepository.searchByAddressKeyword(eq("아산"))).willReturn(List.of(asan));

        List<ToiletSummaryResponse> results = toiletService.searchToilets("아산", null, null);

        assertEquals(1, results.size());
        assertEquals("충청남도 아산시 온천동", results.get(0).getAddress());
        org.mockito.BDDMockito.then(toiletRepository).should(org.mockito.Mockito.never())
                .searchByKeyword(org.mockito.ArgumentMatchers.anyString());
    }

    @Test
    @DisplayName("아산과 아산시는 지역 검색이고 주소가 충돌하는 시설은 제외한다")
    void asanAliasesRequireMatchingAdministrativeAddress() {
        Toilet asan = Toilet.builder().id(12L).name("아산주유소 인근 화장실")
                .address("충청남도 아산시 온천동")
                .lotAddress("충남 아산시 온천동")
                .sourceType(SourceType.PUBLIC_DATA).build();
        Toilet conflicting = Toilet.builder().id(13L).name("아산")
                .address("충청남도 아산시 온천동")
                .lotAddress("경기도 평택시 비전동")
                .sourceType(SourceType.PUBLIC_DATA).build();
        given(toiletRepository.searchByAddressKeyword(eq("아산"))).willReturn(List.of(asan, conflicting));
        given(toiletRepository.searchByAddressKeyword(eq("아산시"))).willReturn(List.of(asan, conflicting));

        List<ToiletSummaryResponse> aliasResults = toiletService.searchToilets("아산", null, null);
        List<ToiletSummaryResponse> fullNameResults = toiletService.searchToilets("아산시", null, null);

        assertEquals(List.of(12L), aliasResults.stream().map(ToiletSummaryResponse::getId).toList());
        assertEquals(List.of(12L), fullNameResults.stream().map(ToiletSummaryResponse::getId).toList());
    }

    @Test
    @DisplayName("아산리가 지역 별칭으로 처리되지 않고 일반 검색을 사용한다")
    void asanRiUsesGeneralSearch() {
        Toilet named = Toilet.builder().id(14L).name("아산리 공중화장실")
                .address("충청남도 아산시 인주면 아산리")
                .sourceType(SourceType.PUBLIC_DATA).build();
        given(toiletRepository.searchByKeyword(eq("아산리"))).willReturn(List.of(named));

        List<ToiletSummaryResponse> results = toiletService.searchToilets("아산리", null, null);

        assertEquals(List.of(14L), results.stream().map(ToiletSummaryResponse::getId).toList());
        org.mockito.BDDMockito.then(toiletRepository).should(org.mockito.Mockito.never())
                .searchByAddressKeyword(eq("아산리"));
    }

    @Test
    @DisplayName("일반 검색은 주소 결과가 있어도 시설명·주소·분류 통합 검색 결과를 사용한다")
    void generalSearchUsesAllSearchableFields() {
        Toilet named = Toilet.builder()
                .id(11L).name("문화회관 화장실").address("경기도 평택시")
                .sourceType(SourceType.PUBLIC_DATA).build();
        given(toiletRepository.searchByKeyword(eq("문화회관"))).willReturn(List.of(named));

        List<ToiletSummaryResponse> results = toiletService.searchToilets("문화회관", null, null);

        assertEquals(1, results.size());
        assertEquals("문화회관 화장실", results.get(0).getName());
    }

    @Test
    @DisplayName("지역 별칭은 주소 일치가 없으면 타 지역 시설명으로 검색하지 않는다")
    void regionAliasDoesNotFallBackToFacilityName() {
        given(toiletRepository.searchByAddressKeyword(eq("아산"))).willReturn(List.of());

        List<ToiletSummaryResponse> results = toiletService.searchToilets("아산", null, null);

        assertTrue(results.isEmpty());
        org.mockito.BDDMockito.then(toiletRepository).should(org.mockito.Mockito.never())
                .searchByKeyword(org.mockito.ArgumentMatchers.anyString());
    }

    @Test
    @DisplayName("요청된 지역 별칭 네 곳은 주소 검색 결과만 반환한다")
    void requestedCityAliasesUseAddressOnlySearch() {
        List<String> regions = List.of("아산", "천안", "평택", "부산");
        List<String> addresses = List.of(
                "충청남도 아산시 온천동", "충청남도 천안시 동남구", "경기도 평택시 비전동", "부산광역시 해운대구"
        );
        for (int index = 0; index < regions.size(); index++) {
            String region = regions.get(index);
            String address = addresses.get(index);
            Toilet toilet = Toilet.builder().id((long) index + 20).name("공중화장실")
                    .address(address).sourceType(SourceType.PUBLIC_DATA).build();
            given(toiletRepository.searchByAddressKeyword(eq(region))).willReturn(List.of(toilet));

            List<ToiletSummaryResponse> results = toiletService.searchToilets(region, null, null);

            assertEquals(1, results.size(), region);
            assertTrue(results.get(0).getAddress().contains(region), region);
        }
        org.mockito.BDDMockito.then(toiletRepository).should(org.mockito.Mockito.never())
                .searchByKeyword(org.mockito.ArgumentMatchers.anyString());
    }
}

