package ru.tutorcrm;

import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.*;
import java.time.*;
import java.util.*;
import static ru.tutorcrm.Models.*;

@RestController
@RequestMapping("/api")
public class ApiController {
    private final CrmService crm;
    private final Clock clock;
    public ApiController(CrmService crm,Clock clock) { this.crm=crm; this.clock=clock; }
    @PostMapping("/series") @ResponseStatus(org.springframework.http.HttpStatus.CREATED)
    SeriesResult series(@Valid @RequestBody SeriesInput p) { return crm.repeat(p); }
    @PostMapping("/series/{id}/stop-from/{event}")
    Map<String,Integer> stop(@PathVariable long id,@PathVariable long event) { return Map.of("cancelled",crm.stopSeries(id,event)); }
    @GetMapping("/topics") List<Topic> allTopics() { return crm.allTopics(); }
    @PutMapping("/students/{id}/passed") Student passed(@PathVariable long id,@Valid @RequestBody PassedInput p) { return crm.setPassed(id,p); }
    @PutMapping("/students/{id}/topics/{tid}") Topic editTopic(@PathVariable long id,@PathVariable long tid,@Valid @RequestBody TopicInput p) { return crm.editTopic(id,tid,p); }
    @GetMapping("/teams") List<Team> teams() { return crm.teams(); }
    @PostMapping("/teams") long newTeam(@Valid @RequestBody TeamInput p) { return crm.saveTeam(null,p); }
    @PutMapping("/teams/{id}") long updateTeam(@PathVariable long id,@Valid @RequestBody TeamInput p) { return crm.saveTeam(id,p); }
    @PostMapping("/events") long newEvent(@Valid @RequestBody EventInput p) { return crm.saveEvent(null,p); }
    @PutMapping("/events/{id}") long updateEvent(@PathVariable long id,@Valid @RequestBody EventInput p) { return crm.saveEvent(id,p); }
    @PostMapping("/events/{id}/complete") @ResponseStatus(org.springframework.http.HttpStatus.NO_CONTENT) void finishEvent(@PathVariable long id,@Valid @RequestBody Attendance p) { crm.finishEvent(id,p); }
    @PostMapping("/events/{id}/cancel") @ResponseStatus(org.springframework.http.HttpStatus.NO_CONTENT) void cancelEvent(@PathVariable long id) { crm.removeEvent(id,false); }
    @DeleteMapping("/events/{id}") @ResponseStatus(org.springframework.http.HttpStatus.NO_CONTENT) void deleteEvent(@PathVariable long id) { crm.removeEvent(id,true); }
    @GetMapping("/config") Map<String,Object> config() { return Map.of("calendarId",crm.calendarId(),"zone",clock.getZone().toString(),"today",LocalDate.now(clock)); }
    @GetMapping("/students") List<Student> students() { return crm.students(); }
    @PostMapping("/students") @ResponseStatus(org.springframework.http.HttpStatus.CREATED)
    Student createStudent(@Valid @RequestBody StudentInput input) { return crm.createStudent(input); }
    @PutMapping("/students/{id}") Student updateStudent(@PathVariable long id,@Valid @RequestBody StudentInput input) { return crm.updateStudent(id,input); }
    @PutMapping("/students/{id}/plan") Student plan(@PathVariable long id,@Valid @RequestBody PlanInput input) { return crm.updatePlan(id,input); }
    @GetMapping("/students/{id}/topics") List<Topic> topics(@PathVariable long id) { return crm.topics(id); }
    @PostMapping("/students/{id}/topics") @ResponseStatus(org.springframework.http.HttpStatus.CREATED)
    Topic addTopic(@PathVariable long id,@Valid @RequestBody TopicInput input) { return crm.addTopic(id,input); }
    @GetMapping("/lessons") List<Lesson> lessons() { return crm.lessons(); }
    @PostMapping("/lessons") @ResponseStatus(org.springframework.http.HttpStatus.CREATED)
    Lesson createLesson(@Valid @RequestBody LessonInput input) { return crm.createLesson(input); }
    @PutMapping("/lessons/{id}") Lesson updateLesson(@PathVariable long id,@Valid @RequestBody LessonInput input) { return crm.updateLesson(id,input); }
    @PostMapping("/lessons/{id}/complete") Lesson complete(@PathVariable long id,@Valid @RequestBody CompleteInput input) { return crm.complete(id,input); }
    @PostMapping("/lessons/{id}/cancel") Lesson cancel(@PathVariable long id) { return crm.cancel(id); }
    @DeleteMapping("/lessons/{id}") @ResponseStatus(org.springframework.http.HttpStatus.NO_CONTENT)
    void deleteLesson(@PathVariable long id) { crm.deleteLesson(id); }
    @GetMapping("/payments") List<Payment> payments() { return crm.payments(); }
    @PostMapping("/payments") @ResponseStatus(org.springframework.http.HttpStatus.CREATED)
    Payment payment(@Valid @RequestBody PaymentInput input) { return crm.addPayment(input); }
    @DeleteMapping("/payments/{id}") @ResponseStatus(org.springframework.http.HttpStatus.NO_CONTENT)
    void deletePayment(@PathVariable long id) { crm.deletePayment(id); }
    @GetMapping("/stats") Stats stats(@RequestParam LocalDate from,@RequestParam LocalDate to) { return crm.stats(from,to); }
}
