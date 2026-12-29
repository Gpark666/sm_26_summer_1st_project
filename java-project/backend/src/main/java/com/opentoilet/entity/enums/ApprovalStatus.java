package com.opentoilet.entity.enums;

// 신규 사용자 등록 화장실의 승인 상태 구분
public enum ApprovalStatus {
    PENDING("승인 대기"),
    APPROVED("승인 완료"),
    REJECTED("반려");

    private final String description;

    ApprovalStatus(String description) {
        this.description = description;
    }

    public String getDescription() {
        return description;
    }
}
