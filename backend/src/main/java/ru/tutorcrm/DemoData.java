package ru.tutorcrm;

import org.springframework.boot.CommandLineRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;
import java.math.BigDecimal;
import java.time.*;
import static ru.tutorcrm.Models.*;

@Component
@ConditionalOnProperty(name="crm.demo",havingValue="true")
public class DemoData implements CommandLineRunner {
    private final CrmService crm;
    private final Clock clock;
    public DemoData(CrmService crm,Clock clock) { this.crm=crm; this.clock=clock; }
    @Override @Transactional public void run(String... args) {
        if(!crm.students().isEmpty()) return;
        var anna=crm.createStudent(new StudentInput("Анна Смирнова","11 класс","ЕГЭ · 85+ баллов",new BigDecimal("1800"),true));
        var mark=crm.createStudent(new StudentInput("Марк Волков","9 класс","Подготовка к ОГЭ",new BigDecimal("1500"),true));
        var alice=crm.createStudent(new StudentInput("Алиса Новикова","7 класс","Уверенная пятёрка",new BigDecimal("1200"),true));
        crm.addTopic(anna.id(),new TopicInput("Квадратные уравнения","Задачи 1–5 из подборки"));
        crm.addTopic(anna.id(),new TopicInput("Неравенства","Решить 6 неравенств"));
        crm.addTopic(mark.id(),new TopicInput("Линейные функции","Построить 4 графика"));
        crm.addTopic(alice.id(),new TopicInput("Дроби и проценты","Задачи 12–16"));
        var today=LocalDate.now(clock);
        var past=today.minusDays(2).atTime(16,0).atZone(clock.getZone()).toOffsetDateTime();
        var done=crm.createLesson(new LessonInput(anna.id(),past,past.plusHours(1),anna.price(),"","Разобрали ошибки в дискриминанте"));
        crm.complete(done.id(),new CompleteInput(false,null));
        crm.addPayment(new PaymentInput(anna.id(),today.minusDays(3),new BigDecimal("3600"),"Аванс за два занятия"));
        var markPast=past.plusHours(2);
        var markDone=crm.createLesson(new LessonInput(mark.id(),markPast,markPast.plusHours(1),mark.price(),"",""));
        crm.complete(markDone.id(),new CompleteInput(false,null));
        var next=today.plusDays(1).atTime(16,0).atZone(clock.getZone()).toOffsetDateTime();
        crm.createLesson(new LessonInput(anna.id(),next,next.plusHours(1),anna.price(),"","Онлайн"));
        crm.createLesson(new LessonInput(mark.id(),next.plusHours(2),next.plusHours(3),mark.price(),"",""));
        crm.createLesson(new LessonInput(alice.id(),next.plusDays(1),next.plusDays(1).plusHours(1),alice.price(),"",""));
    }
}
