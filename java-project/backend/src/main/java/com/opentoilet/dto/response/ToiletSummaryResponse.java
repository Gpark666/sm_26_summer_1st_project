package com.opentoilet.dto.response;

import com.opentoilet.entity.Toilet;
import com.opentoilet.entity.enums.HygieneStatus;
import com.opentoilet.entity.enums.SourceType;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;

@Getter
@Builder
@AllArgsConstructor
public class ToiletSummaryResponse {

    private Long id;
    private String name;
    private String address;
    private String lotAddress;
    private String facilityType;
    private Double latitude;
    private Double longitude;
    private Integer distanceMeter;
    private Boolean isOpenNow;
    private String openTimeInfo;
    private Boolean hasDisabledToilet;
    private Boolean hasDiaperTable;
    private Boolean hasTissue;
    private Boolean isUnisex;
    private HygieneStatus hygieneStatus;
    private String dataSource;

    // Entity와 계산된 거리를 받아 DTO로 변환
    public static ToiletSummaryResponse from(Toilet toilet, Integer distanceMeter, Boolean isOpenNow) {
        SourceType sourceType = toilet.getSourceType();
        return ToiletSummaryResponse.builder()
                .id(toilet.getId())
                .name(toilet.getName())
                .address(toilet.getAddress())
                .lotAddress(toilet.getLotAddress())
                .facilityType(toilet.getFacilityType())
                .latitude(toilet.getLatitude())
                .longitude(toilet.getLongitude())
                .distanceMeter(distanceMeter)
                .isOpenNow(isOpenNow != null ? isOpenNow : toilet.getIsOpen24h())
                .openTimeInfo(toilet.getOpenTimeInfo())
                .hasDisabledToilet(toilet.getHasDisabledToilet())
                .hasDiaperTable(toilet.getHasDiaperTable())
                .hasTissue(toilet.getHasTissue())
                .isUnisex(toilet.getIsUnisex())
                .hygieneStatus(toilet.getHygieneStatus())
                .dataSource(sourceType != null ? sourceType.name().toLowerCase() : null)
                .build();
    }
}
