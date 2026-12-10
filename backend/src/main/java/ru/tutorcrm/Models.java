package ru.tutorcrm;

import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;

public final class Models {
    private Models() {}
    public record StudentInput(
        @NotBlank @Size(max=200) String fullName,
        @Size(max=40) String grade, @Size(max=200) String goal,
        @NotNull @DecimalMin("0") @DecimalMax("1000000") @Digits(integer=7,fraction=2) BigDecimal price,
        @NotNull Boolean active) {}
    public record Student(long id, String fullName, String grade, String goal, BigDecimal price,
        boolean active, BigDecimal balance, String homework, String problems, String passed) {}
    public record TopicInput(@NotBlank @Size(max=300) String title, @Size(max=4000) String homework) {}
    public record Topic(long id, long studentId, String title, String homework, OffsetDateTime completedAt) {}
    public record PlanInput(@Size(max=4000) String homework, @Size(max=4000) String problems) {}
    public record TopicEdit(@NotNull Long id, @NotNull @Size(max=300) String title,@Size(max=4000) String homework) {}
    public record LessonInput(
        @NotNull @Positive Long studentId,
        @NotNull OffsetDateTime startsAt, @NotNull OffsetDateTime endsAt,
        @NotNull @DecimalMin("0") @DecimalMax("1000000") @Digits(integer=7,fraction=2) BigDecimal price,
        @Size(max=300) String topic, @Size(max=4000) String notes, Boolean autoTopic, @jakarta.validation.Valid PlanInput plan, @jakarta.validation.Valid TopicEdit topicEdit) {
        public LessonInput(Long studentId,OffsetDateTime startsAt,OffsetDateTime endsAt,BigDecimal price,String topic,String notes,Boolean autoTopic) { this(studentId,startsAt,endsAt,price,topic,notes,autoTopic,null,null); }
        public LessonInput(Long studentId, OffsetDateTime startsAt, OffsetDateTime endsAt, BigDecimal price, String topic, String notes) {
            this(studentId, startsAt, endsAt, price, topic, notes, null);
        }
    }
    public record Lesson(long id, long studentId, String studentName, OffsetDateTime startsAt,
        OffsetDateTime endsAt, BigDecimal price, String topic, Long topicId, String notes, String status,
        BigDecimal paidAmount, String calendarStatus, Long eventId, boolean absent, String givenHomework, Long seriesId, Integer repeatWeeks, Integer occurrenceNo) {}
    public record Member(@NotNull @Positive Long studentId, @NotNull @DecimalMin("0") @DecimalMax("1000000") @Digits(integer=7,fraction=2) BigDecimal price) {}
    public record EventInput(@NotNull OffsetDateTime startsAt,@NotNull OffsetDateTime endsAt,
        @Size(max=300) String topic,@Size(max=4000) String notes,@NotEmpty java.util.List<@NotNull @jakarta.validation.Valid Member> members) {}
    public record SeriesInput(@Positive Long existingId, @Min(1) @Max(2) int weeks,
        @Min(2) @Max(104) Integer count, LocalDate until,
        @jakarta.validation.Valid LessonInput lesson, @jakarta.validation.Valid EventInput event) {}
    public record SeriesResult(long seriesId,int count) {}
    public record Result(@Positive long studentId,@NotNull Boolean present,@Size(max=300) String topic,@Size(max=4000) String homework,boolean finishTopic) {}
    public record Attendance(@NotEmpty java.util.List<@NotNull @jakarta.validation.Valid Result> results) {}
    public record PassedInput(@NotNull @Size(max=100000) String passed) {}
    public record TeamInput(@NotBlank @Size(max=120) String name,@Size(min=2) @NotNull java.util.List<@Positive @NotNull Long> studentIds) {}
    public record Team(long id,String name,java.util.List<Long> studentIds) {}
    public record CompleteInput(boolean finishTopic, @Size(max=4000) String homework, @Size(max=300) String topic) {
        public CompleteInput(boolean finishTopic, String homework) { this(finishTopic, homework, null); }
    }
    public record PaymentInput(@NotNull @Positive Long studentId, @NotNull LocalDate paidOn,
        @NotNull @DecimalMin("0.01") @DecimalMax("10000000") @Digits(integer=8,fraction=2) BigDecimal amount,
        @Size(max=1000) String comment) {}
    public record Payment(long id, long studentId, String studentName, LocalDate paidOn, BigDecimal amount, String comment) {}
    public record StudentStats(long studentId, String fullName, BigDecimal received, BigDecimal charged,
        BigDecimal balance, long lessonCount) {}
    public record Stats(LocalDate from, LocalDate to, BigDecimal received, BigDecimal charged,
        long completedLessons, long plannedLessons, BigDecimal totalDebt, BigDecimal totalAdvance,
        java.util.List<StudentStats> students) {}
}
