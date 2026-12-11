package ru.tutorcrm;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.context.annotation.Import;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import java.math.BigDecimal;
import java.time.*;
import static ru.tutorcrm.Models.*;
import static org.assertj.core.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties="crm.auth-file=src/test/resources/test-account.json") @AutoConfigureMockMvc @ActiveProfiles("test") @Transactional @Import(CrmTests.TestClock.class)
class CrmTests {
    @TestConfiguration static class TestClock {
        @Bean @Primary Clock fixedClock() { return Clock.fixed(Instant.parse("2026-10-06T12:00:00Z"),ZoneId.of("Asia/Krasnoyarsk")); }
    }
    @Autowired CrmService crm;
    @Autowired MockMvc http;
    Student pupil() { return crm.createStudent(new StudentInput("Тестовый ученик","9","ОГЭ",new BigDecimal("700.10"),true)); }
    Lesson lesson(Student s,String date) {
        var start=OffsetDateTime.parse(date);
        return crm.createLesson(new LessonInput(s.id(),start,start.plusHours(1),s.price(),"",""));
    }
    @Test void moneySnapshotAndRepeatedCompletion() {
        var s=pupil(); crm.addTopic(s.id(),new TopicInput("Тестовая тема",""));
        var l=lesson(s,"2026-10-05T16:00:00+07:00");
        crm.addPayment(new PaymentInput(s.id(),LocalDate.of(2026,10,4),new BigDecimal("1000.20"),""));
        crm.updateStudent(s.id(),new StudentInput(s.fullName(),s.grade(),s.goal(),new BigDecimal("900"),true));
        crm.complete(l.id(),new CompleteInput(false,null));
        crm.complete(l.id(),new CompleteInput(false,null));
        assertThat(crm.lesson(l.id()).price()).isEqualByComparingTo("700.10");
        assertThat(crm.student(s.id()).balance()).isEqualByComparingTo("300.10");
        assertThatThrownBy(()->crm.cancel(l.id())).isInstanceOf(ResponseStatusException.class);
    }
    @Test void cancellationFreesCalendarWithoutCharge() {
        var s=pupil(); var l=lesson(s,"2026-10-05T16:00:00+07:00");
        assertThatThrownBy(()->lesson(s,"2026-10-05T09:30:00Z")).isInstanceOf(ResponseStatusException.class);
        crm.cancel(l.id());
        assertThat(crm.student(s.id()).balance()).isEqualByComparingTo("0");
        assertThat(lesson(s,"2026-10-05T16:00:00+07:00").status()).isEqualTo("PLANNED");
        assertThatThrownBy(()->crm.complete(l.id(),new CompleteInput(false,null))).isInstanceOf(ResponseStatusException.class);
    }
    @Test void topicAdvancesOnlyWhenFinishedAndHomeworkCanBeOverridden() {
        var s=pupil();
        var first=crm.addTopic(s.id(),new TopicInput("Уравнения","Задачи 1–5"));
        crm.addTopic(s.id(),new TopicInput("Функции","Построить графики"));
        var partial=lesson(s,"2026-10-04T16:00:00+07:00");
        crm.complete(partial.id(),new CompleteInput(false,null));
        assertThat(crm.topics(s.id()).get(0).completedAt()).isNull();
        var done=lesson(s,"2026-10-05T16:00:00+07:00");
        crm.complete(done.id(),new CompleteInput(true,null));
        assertThat(crm.topics(s.id()).get(0).id()).isEqualTo(first.id());
        assertThat(crm.topics(s.id()).get(0).completedAt()).isNotNull();
        assertThat(crm.student(s.id()).homework()).isEqualTo("Построить графики");
        var next=lesson(s,"2026-10-06T10:00:00+07:00");
        crm.complete(next.id(),new CompleteInput(true,"Повторить всё"));
        assertThat(crm.student(s.id()).homework()).isEqualTo("Повторить всё");
    }
    @Test void futureAndInactiveLessonsAreRejected() {
        var s=pupil(); var future=lesson(s,"2026-10-07T16:00:00+07:00");
        assertThatThrownBy(()->crm.complete(future.id(),new CompleteInput(false,null))).isInstanceOf(ResponseStatusException.class);
        assertThat(crm.student(s.id()).balance()).isEqualByComparingTo("0");
        crm.updateStudent(s.id(),new StudentInput(s.fullName(),"","",s.price(),false));
        assertThatThrownBy(()->lesson(s,"2026-10-08T16:00:00+07:00")).isInstanceOf(ResponseStatusException.class);
    }
    @Test void statisticsUsesLocalDatesAndBalanceIncludesAllHistory() {
        var s=pupil();
        crm.addTopic(s.id(),new TopicInput("Тестовая тема",""));
        crm.addPayment(new PaymentInput(s.id(),LocalDate.of(2026,9,30),new BigDecimal("1000"),""));
        var boundary=lesson(s,"2026-09-30T18:00:00Z"); // 1 October, 01:00 Krasnoyarsk
        crm.complete(boundary.id(),new CompleteInput(false,null));
        var stats=crm.stats(LocalDate.of(2026,10,1),LocalDate.of(2026,10,1));
        assertThat(stats.received()).isEqualByComparingTo("0");
        assertThat(stats.charged()).isEqualByComparingTo("700.10");
        assertThat(stats.completedLessons()).isEqualTo(1);
        assertThat(stats.totalAdvance()).isEqualByComparingTo("299.90");
        crm.deletePayment(crm.payments().get(0).id());
        assertThat(crm.student(s.id()).balance()).isEqualByComparingTo("-700.10");
    }
    @Test void apiValidatesInputAndReportsBusinessErrors() throws Exception {
        http.perform(post("/api/students").sessionAttr("crm.signed-in-at",System.currentTimeMillis()).header("Origin","http://127.0.0.1:8080").contentType("application/json").content("{\"fullName\":\"\",\"price\":12.345,\"active\":true}"))
            .andExpect(status().isBadRequest()).andExpect(jsonPath("$.message").exists());
        http.perform(get("/api/stats").sessionAttr("crm.signed-in-at",System.currentTimeMillis()).header("Origin","http://127.0.0.1:8080").param("from","2026-10-06").param("to","2026-10-01"))
            .andExpect(status().isBadRequest());
        http.perform(post("/api/lessons/999/complete").sessionAttr("crm.signed-in-at",System.currentTimeMillis()).header("Origin","http://127.0.0.1:8080").contentType("application/json").content("{\"finishTopic\":false}"))
            .andExpect(status().isNotFound());
    }
    @Test void chronologicalInsertMoveCancelAndDeleteResequenceWithoutDuplicates() {
        var s=pupil();
        var a=crm.addTopic(s.id(),new TopicInput("A",""));
        var b=crm.addTopic(s.id(),new TopicInput("B",""));
        var c=crm.addTopic(s.id(),new TopicInput("C",""));
        var late=lesson(s,"2026-10-05T16:00:00+07:00");
        var later=lesson(s,"2026-10-05T18:00:00+07:00");
        var early=lesson(s,"2026-10-05T14:00:00+07:00");
        assertThat(crm.lesson(early.id()).topicId()).isEqualTo(a.id());
        assertThat(crm.lesson(late.id()).topicId()).isEqualTo(b.id());
        assertThat(crm.lesson(later.id()).topicId()).isEqualTo(c.id());
        var moved=OffsetDateTime.parse("2026-10-05T20:00:00+07:00");
        crm.updateLesson(early.id(),new LessonInput(s.id(),moved,moved.plusHours(1),s.price(),"A","",true));
        assertThat(crm.lesson(late.id()).topicId()).isEqualTo(a.id());
        assertThat(crm.lesson(later.id()).topicId()).isEqualTo(b.id());
        assertThat(crm.lesson(early.id()).topicId()).isEqualTo(c.id());
        crm.cancel(late.id());
        assertThat(crm.lesson(later.id()).topicId()).isEqualTo(a.id());
        assertThat(crm.lesson(early.id()).topicId()).isEqualTo(b.id());
        crm.deleteLesson(later.id());
        assertThat(crm.lesson(early.id()).topicId()).isEqualTo(a.id());
        assertThat(crm.topics(s.id())).hasSize(3);
    }
    @Test void calendarCustomTopicAppearsInThePlanAtItsChronologicalSlot() {
        var s=pupil();
        crm.addTopic(s.id(),new TopicInput("A",""));
        crm.addTopic(s.id(),new TopicInput("B",""));
        var first=lesson(s,"2026-10-05T14:00:00+07:00");
        var last=lesson(s,"2026-10-05T18:00:00+07:00");
        var t=OffsetDateTime.parse("2026-10-05T16:00:00+07:00");
        var custom=crm.createLesson(new LessonInput(s.id(),t,t.plusHours(1),s.price(),"X","",false));
        assertThat(crm.topics(s.id()).stream().map(Topic::title)).containsExactly("A","X","B");
        assertThat(crm.lesson(first.id()).topic()).isEqualTo("A");
        assertThat(custom.topic()).isEqualTo("X");
        assertThat(crm.lesson(last.id()).topic()).isEqualTo("B");
    }
    @Test void missingTopicIsRequiredOnCompletionAndCustomLaterTopicDoesNotMoveIntoEarlierEmptySlots() {
        var s=pupil();
        var first=lesson(s,"2026-10-05T14:00:00+07:00");
        var t=OffsetDateTime.parse("2026-10-05T16:00:00+07:00");
        var custom=crm.createLesson(new LessonInput(s.id(),t,t.plusHours(1),s.price(),"Геометрия","",false));
        assertThat(crm.lesson(first.id()).topic()).isEmpty();
        assertThat(custom.topic()).isEqualTo("Геометрия");
        assertThatThrownBy(()->crm.complete(first.id(),new CompleteInput(true,null))).isInstanceOf(ResponseStatusException.class);
        assertThat(crm.student(s.id()).balance()).isEqualByComparingTo("0");
        crm.complete(first.id(),new CompleteInput(true,null,"Уравнения"));
        assertThat(crm.lesson(first.id()).topic()).isEqualTo("Уравнения");
        assertThat(crm.lesson(custom.id()).topic()).isEqualTo("Геометрия");
    }
    @Test void completingOutOfOrderFreezesHistoryAndMovesOnlyPendingLessons() {
        var s=pupil();
        crm.addTopic(s.id(),new TopicInput("A",""));
        crm.addTopic(s.id(),new TopicInput("B",""));
        crm.addTopic(s.id(),new TopicInput("C",""));
        var first=lesson(s,"2026-10-05T14:00:00+07:00");
        var second=lesson(s,"2026-10-05T16:00:00+07:00");
        crm.complete(second.id(),new CompleteInput(true,null));
        var earlier=lesson(s,"2026-10-05T12:00:00+07:00");
        assertThat(crm.lesson(second.id()).topic()).isEqualTo("B");
        assertThat(crm.lesson(earlier.id()).topic()).isEqualTo("A");
        assertThat(crm.lesson(first.id()).topic()).isEqualTo("C");
        assertThatThrownBy(()->crm.deleteLesson(second.id())).isInstanceOf(ResponseStatusException.class);
    }
    @Test void paidUnpaidAndPlannedStatusesUseFifoAndCancelledLessonsDoNotConsumePayments() {
        var s=pupil();
        crm.addTopic(s.id(),new TopicInput("A",""));
        crm.addTopic(s.id(),new TopicInput("B",""));
        var first=lesson(s,"2026-10-05T14:00:00+07:00");
        var second=lesson(s,"2026-10-05T16:00:00+07:00");
        var future=lesson(s,"2026-10-07T16:00:00+07:00");
        assertThat(first.calendarStatus()).isEqualTo("UNPAID");
        assertThat(future.calendarStatus()).isEqualTo("PLANNED");
        var payment=crm.addPayment(new PaymentInput(s.id(),LocalDate.of(2026,10,5),new BigDecimal("1000"),""));
        assertThat(crm.lesson(first.id()).calendarStatus()).isEqualTo("PAID");
        assertThat(crm.lesson(second.id()).calendarStatus()).isEqualTo("UNPAID");
        assertThat(crm.lesson(second.id()).paidAmount()).isEqualByComparingTo("299.90");
        crm.cancel(first.id());
        assertThat(crm.lesson(second.id()).calendarStatus()).isEqualTo("PAID");
        assertThat(crm.lesson(first.id()).calendarStatus()).isEqualTo("CANCELLED");
        crm.deletePayment(payment.id());
        assertThat(crm.lesson(second.id()).calendarStatus()).isEqualTo("UNPAID");
    }
    @Test void unfinishedLessonCanBeDeletedThroughApi() throws Exception {
        var s=pupil(); var l=lesson(s,"2026-10-05T14:00:00+07:00");
        http.perform(delete("/api/lessons/"+l.id()).sessionAttr("crm.signed-in-at",System.currentTimeMillis()).header("Origin","http://127.0.0.1:8080")).andExpect(status().isNoContent());
        assertThatThrownBy(()->crm.lesson(l.id())).isInstanceOf(ResponseStatusException.class);
    }
}
