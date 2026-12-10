package ru.tutorcrm;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;
import static ru.tutorcrm.Models.*;
import java.math.BigDecimal;
import java.time.*;
import java.util.*;

@Service
public class CrmService {
    private final JdbcTemplate db;
    private final Clock clock;
    public CrmService(JdbcTemplate db, Clock clock) { this.db=db; this.clock=clock; }
    static String clean(String value) { return value == null ? "" : value.trim(); }
    static BigDecimal money(long kopecks) { return BigDecimal.valueOf(kopecks, 2); }
    static long kopecks(BigDecimal amount) {
        try { return amount.movePointRight(2).longValueExact(); }
        catch (ArithmeticException ex) { throw new ResponseStatusException(BAD_REQUEST, "У суммы допускается не более двух знаков после запятой"); }
    }
    private long sum(String sql, Object... args) {
        Long result=db.queryForObject(sql, Long.class, args); return result == null ? 0 : result;
    }
    private <T> T one(String sql, RowMapper<T> mapper, Object... args) {
        var rows=db.query(sql, mapper, args);
        if (rows.isEmpty()) throw new ResponseStatusException(NOT_FOUND, "Запись не найдена");
        return rows.get(0);
    }
    private long generatedId(String sql, Object... args) {
        var holder=new org.springframework.jdbc.support.GeneratedKeyHolder();
        db.update(connection -> {
            var stmt=connection.prepareStatement(sql, new String[]{"id"});
            for (int i=0; i<args.length; i++) stmt.setObject(i+1,args[i]);
            return stmt;
        },holder);
        return Objects.requireNonNull(holder.getKey()).longValue();
    }
    private final RowMapper<Student> studentMapper=(rs,n) -> new Student(rs.getLong("id"),
        rs.getString("full_name"),rs.getString("grade"),rs.getString("goal"),money(rs.getLong("price_kopecks")),
        rs.getBoolean("active"),money(rs.getLong("balance")),rs.getString("homework"),rs.getString("problems"),rs.getString("passed"));
    private static final String STUDENTS="SELECT s.*, " +
        "COALESCE((SELECT SUM(p.amount_kopecks) FROM payments p WHERE p.student_id=s.id),0) - " +
        "COALESCE((SELECT SUM(l.price_kopecks) FROM lessons l WHERE l.student_id=s.id AND l.status='COMPLETED'),0) AS balance FROM students s";
    public List<Student> students() { return db.query(STUDENTS+" ORDER BY s.active DESC,s.full_name",studentMapper); }
    public Student student(long id) { return one(STUDENTS+" WHERE s.id=?",studentMapper,id); }
    public Student createStudent(StudentInput input) {
        long id=generatedId("INSERT INTO students(full_name,grade,goal,price_kopecks,active) VALUES(?,?,?,?,?)",
            clean(input.fullName()),clean(input.grade()),clean(input.goal()),kopecks(input.price()),input.active());
        return student(id);
    }
    public Student updateStudent(long id,StudentInput input) {
        student(id);
        db.update("UPDATE students SET full_name=?,grade=?,goal=?,price_kopecks=?,active=? WHERE id=?",
            clean(input.fullName()),clean(input.grade()),clean(input.goal()),kopecks(input.price()),input.active(),id);
        return student(id);
    }
    public Student updatePlan(long id,PlanInput input) {
        student(id);
        db.update("UPDATE students SET homework=?,problems=? WHERE id=?",clean(input.homework()),clean(input.problems()),id);
        return student(id);
    }
    private final RowMapper<Topic> topicMapper=(rs,n)->new Topic(rs.getLong("id"),rs.getLong("student_id"),
        rs.getString("title"),rs.getString("homework"),rs.getObject("completed_at",OffsetDateTime.class));
    public List<Topic> topics(long studentId) {
        student(studentId); return db.query("SELECT * FROM topics WHERE student_id=? ORDER BY position_no,id",topicMapper,studentId);
    }
    private Topic currentTopic(long studentId) {
        var rows=db.query("SELECT * FROM topics WHERE student_id=? AND completed_at IS NULL ORDER BY position_no,id LIMIT 1",topicMapper,studentId);
        return rows.isEmpty() ? null : rows.get(0);
    }
    @Transactional
    public Topic addTopic(long studentId,TopicInput input) {
        lockCalendar();
        var pupil=student(studentId);
        boolean first=currentTopic(studentId)==null || currentTopic(studentId).title().isBlank();
        var empty=pendingTopics(studentId).stream().filter(t->t.title().isBlank()).findFirst().orElse(null);
        long id;
        if(empty==null) id=createTopic(studentId,clean(input.title()),clean(input.homework()),null);
        else {
            id=empty.id();
            db.update("UPDATE topics SET title=?,homework=? WHERE id=?",clean(input.title()),clean(input.homework()),id);
        }
        var topic=one("SELECT * FROM topics WHERE id=?",topicMapper,id);
        resequenceStudent(studentId);
        if(first && pupil.homework().isBlank()) db.update("UPDATE students SET homework=? WHERE id=?",defaultHomework(topic),studentId);
        return topic;
    }
    private long createTopic(long studentId,String title,String homework,OffsetDateTime completedAt) {
        long position=sum("SELECT COALESCE(MAX(position_no),0)+1 FROM topics WHERE student_id=?",studentId);
        return generatedId("INSERT INTO topics(student_id,title,homework,completed_at,position_no) VALUES(?,?,?,?,?)",studentId,title,homework,completedAt,position);
    }
    private List<Topic> pendingTopics(long studentId) {
        return db.query("SELECT * FROM topics WHERE student_id=? AND completed_at IS NULL ORDER BY position_no,id",topicMapper,studentId);
    }
    private List<Lesson> plannedLessons(long studentId) {
        return db.query(LESSONS+" WHERE l.student_id=? AND l.status='PLANNED' ORDER BY l.starts_at,l.id",lessonMapper,studentId);
    }
    private void resequenceStudent(long studentId) {
        var pending=pendingTopics(studentId);
        var planned=plannedLessons(studentId);
        for(int i=0;i<planned.size();i++) {
            Topic topic=i<pending.size() ? pending.get(i) : null;
            db.update("UPDATE lessons SET topic_id=?,topic=? WHERE id=?",topic==null ? null : topic.id(),topic==null ? "" : topic.title(),planned.get(i).id());
        }
    }
    // An explicitly entered calendar topic becomes a plan item at this lesson's chronological slot.
    private void insertCalendarTopic(long lessonId,String title) {
        var target=rawLesson(lessonId);
        var planned=plannedLessons(target.studentId());
        int slot=0;
        while(slot<planned.size() && planned.get(slot).id()!=lessonId) slot++;
        var pending=new ArrayList<>(pendingTopics(target.studentId()));
        // Empty earlier slots must not steal a custom topic intended for a later lesson.
        while(pending.size()<slot) {
            long id=createTopic(target.studentId(),"","",null);
            pending.add(one("SELECT * FROM topics WHERE id=?",topicMapper,id));
        }
        if(slot<pending.size() && pending.get(slot).title().isBlank()) {
            db.update("UPDATE topics SET title=? WHERE id=?",title,pending.get(slot).id());
            return;
        }
        Topic chosen=slot<pending.size() && pending.get(slot).title().equals(title) ? pending.get(slot) :
            pending.stream().filter(t->t.title().equals(title)).findFirst().orElse(null);
        if(chosen==null) {
            long id=createTopic(target.studentId(),title,"",null);
            chosen=one("SELECT * FROM topics WHERE id=?",topicMapper,id);
        }
        long chosenTopicId=chosen.id();
        pending.removeIf(t->t.id()==chosenTopicId);
        pending.add(Math.min(slot,pending.size()),chosen);
        for(int i=0;i<pending.size();i++) db.update("UPDATE topics SET position_no=? WHERE id=?",i+1,pending.get(i).id());
    }
    @Transactional
    public void migrateLegacyPlan() {
        lockCalendar();
        if(sum("SELECT COUNT(*) FROM crm_settings WHERE setting_name='calendar-id'")==0) db.update("INSERT INTO crm_settings(setting_name,setting_value) VALUES('calendar-id',?)",UUID.randomUUID().toString());
        if(sum("SELECT COUNT(*) FROM crm_migrations WHERE name='manual-passed-v1'")==0) {
            for(var pupil:students()) {
                var titles=db.queryForList("SELECT title FROM topics WHERE student_id=? AND completed_at IS NOT NULL AND title<>'' ORDER BY completed_at,id",String.class,pupil.id());
                if(!titles.isEmpty()) db.update("UPDATE students SET passed=? WHERE id=? AND passed=''",String.join("\n",titles),pupil.id());
            }
            db.update("INSERT INTO crm_migrations(name,applied_at) VALUES('manual-passed-v1',?)",OffsetDateTime.now(clock));
        }
        if(sum("SELECT COUNT(*) FROM crm_migrations WHERE name='chronological-plan-v1'")>0) return;
        for(var pupil:students()) {
            var historical=db.query(LESSONS+" WHERE l.student_id=? AND l.status='COMPLETED' AND l.topic_id IS NULL AND l.topic<>'' ORDER BY l.starts_at,l.id",lessonMapper,pupil.id());
            for(var old:historical) {
                long topicId=createTopic(pupil.id(),old.topic(),"",old.endsAt());
                db.update("UPDATE lessons SET topic_id=? WHERE id=?",topicId,old.id());
            }
            for(var old:plannedLessons(pupil.id())) {
                if(old.topicId()==null && !old.topic().isBlank()) insertCalendarTopic(old.id(),old.topic());
            }
            resequenceStudent(pupil.id());
        }
        db.update("INSERT INTO crm_migrations(name,applied_at) VALUES('chronological-plan-v1',?)",OffsetDateTime.now(clock));
    }
    private static String defaultHomework(Topic topic) {
        return topic==null || topic.title().isBlank() ? "" : (topic.homework().isBlank() ? "Отработать: "+topic.title() : topic.homework());
    }
    private final RowMapper<Lesson> lessonMapper=(rs,n)->new Lesson(rs.getLong("id"),rs.getLong("student_id"),
        rs.getString("student_name"),rs.getObject("starts_at",OffsetDateTime.class),rs.getObject("ends_at",OffsetDateTime.class),
        money(rs.getLong("price_kopecks")),rs.getString("topic"),rs.getObject("topic_id",Long.class),rs.getString("notes"),rs.getString("status"),money(0),"PLANNED",rs.getObject("event_id",Long.class),rs.getBoolean("absent"),rs.getString("given_homework"),rs.getObject("series_key",Long.class),rs.getObject("week_step",Integer.class),rs.getObject("occurrence_no",Integer.class));
    private static final String LESSONS="SELECT l.*,s.full_name AS student_name,r.series_key,r.week_step,r.occurrence_no FROM lessons l JOIN students s ON s.id=l.student_id LEFT JOIN repeat_occurrences r ON r.event_key=COALESCE(l.event_id,l.id)";
    @Transactional(readOnly=true,isolation=org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    public List<Lesson> lessons() { return withPayments(db.query(LESSONS+" ORDER BY l.starts_at,l.id",lessonMapper)); }
    private Lesson rawLesson(long id) { return one(LESSONS+" WHERE l.id=?",lessonMapper,id); }
    @Transactional(readOnly=true,isolation=org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    public Lesson lesson(long id) {
        var raw=rawLesson(id);
        return withPayments(db.query(LESSONS+" WHERE l.student_id=? ORDER BY l.starts_at,l.id",lessonMapper,raw.studentId()))
            .stream().filter(l->l.id()==id).findFirst().orElseThrow();
    }
    private List<Lesson> withPayments(List<Lesson> rows) {
        var available=new HashMap<Long,Long>();
        db.query("SELECT student_id,SUM(amount_kopecks) AS paid FROM payments GROUP BY student_id",rs->{
            available.put(rs.getLong("student_id"),rs.getLong("paid"));
        });
        var result=new ArrayList<Lesson>();
        for(var row:rows) {
            long price=kopecks(row.price());
            long paid=0;
            String state;
            if(row.status().equals("CANCELLED")) state="CANCELLED";
            else {
                long remaining=available.getOrDefault(row.studentId(),0L);
                paid=Math.min(price,remaining);
                available.put(row.studentId(),remaining-paid);
                state=row.endsAt().toInstant().isAfter(clock.instant()) ? "PLANNED" : paid==price ? "PAID" : "UNPAID";
            }
            result.add(new Lesson(row.id(),row.studentId(),row.studentName(),row.startsAt(),row.endsAt(),row.price(),row.topic(),row.topicId(),row.notes(),row.status(),money(paid),state,row.eventId(),row.absent(),row.givenHomework(),row.seriesId(),row.repeatWeeks(),row.occurrenceNo()));
        }
        return result;
    }
    private void lockCalendar() { db.queryForList("SELECT id FROM calendar_lock WHERE id=1 FOR UPDATE"); }
    private void validateLesson(LessonInput input, Long existingId) {
        var student=student(input.studentId());
        if(!student.active()) throw new ResponseStatusException(CONFLICT,"Ученик неактивен. Сначала активируйте его карточку");
        long minutes=Duration.between(input.startsAt(),input.endsAt()).toMinutes();
        if(minutes<1 || minutes>720) throw new ResponseStatusException(BAD_REQUEST,"Продолжительность занятия: от 1 минуты до 12 часов");
        long conflicts=sum("SELECT COUNT(*) FROM lessons WHERE status <> 'CANCELLED' AND starts_at < ? AND ends_at > ? AND id <> ?",
            input.endsAt(),input.startsAt(),existingId==null ? -1 : existingId);
        if(conflicts>0) throw new ResponseStatusException(CONFLICT,"Это время пересекается с другим занятием");
    }
    private void applyRequestedTopic(long id,LessonInput input) {
        boolean automatic=input.autoTopic()==null ? clean(input.topic()).isEmpty() : input.autoTopic();
        if(!automatic) {
            if(clean(input.topic()).isEmpty()) throw new ResponseStatusException(BAD_REQUEST,"Укажите тему занятия");
            insertCalendarTopic(id,clean(input.topic()));
        }
        resequenceStudent(input.studentId());
        if(input.topicEdit()!=null) {
            var assigned=rawLesson(id);var edit=input.topicEdit();
            if(!automatic || !Objects.equals(assigned.topicId(),edit.id())) throw new ResponseStatusException(CONFLICT,"Назначенная тема изменилась. Откройте занятие заново");
            db.update("UPDATE topics SET title=?,homework=? WHERE id=? AND student_id=?",clean(edit.title()),clean(edit.homework()),edit.id(),input.studentId());
            resequenceStudent(input.studentId());
        }
        if(input.plan()!=null) updatePlan(input.studentId(),input.plan());
    }
    @Transactional
    public Lesson createLesson(LessonInput input) {
        lockCalendar(); validateLesson(input,null);
        long id=generatedId("INSERT INTO lessons(student_id,starts_at,ends_at,price_kopecks,notes) VALUES(?,?,?,?,?)",
            input.studentId(),input.startsAt(),input.endsAt(),kopecks(input.price()),clean(input.notes()));
        applyRequestedTopic(id,input);
        return lesson(id);
    }
    @Transactional
    public Lesson updateLesson(long id,LessonInput input) {
        lockCalendar(); var old=rawLesson(id); individualOnly(old);
        if(!old.status().equals("PLANNED")) throw new ResponseStatusException(CONFLICT,"Редактировать можно только незавершённое занятие");
        validateLesson(input,id);
        db.update("UPDATE lessons SET student_id=?,starts_at=?,ends_at=?,price_kopecks=?,notes=? WHERE id=?",
            input.studentId(),input.startsAt(),input.endsAt(),kopecks(input.price()),clean(input.notes()),id);
        if(old.studentId()!=input.studentId()) resequenceStudent(old.studentId());
        applyRequestedTopic(id,input);
        return lesson(id);
    }
    @Transactional
    public Lesson complete(long id,CompleteInput input) {
        lockCalendar(); var old=rawLesson(id); individualOnly(old);
        completeMember(id,old,input); return lesson(id);
    }
    private void completeMember(long id,Lesson old,CompleteInput input) {
        if(old.status().equals("COMPLETED")) return;
        if(old.status().equals("CANCELLED")) throw new ResponseStatusException(CONFLICT,"Отменённое занятие нельзя завершить");
        if(old.endsAt().toInstant().isAfter(clock.instant())) throw new ResponseStatusException(CONFLICT,"Завершить занятие можно после времени его окончания");
        String title=input.topic()==null ? old.topic() : clean(input.topic());
        if(title.isBlank()) throw new ResponseStatusException(BAD_REQUEST,"Укажите тему перед завершением занятия");
        if(!title.equals(old.topic()) || old.topicId()==null) {
            insertCalendarTopic(id,title);
            resequenceStudent(old.studentId());
            old=rawLesson(id);
        }
        if(input.finishTopic()) {
            db.update("UPDATE topics SET completed_at=? WHERE id=? AND completed_at IS NULL",OffsetDateTime.now(clock),old.topicId());
        }
        db.update("UPDATE lessons SET status='COMPLETED' WHERE id=?",id);
        resequenceStudent(old.studentId());
        if(input.homework()!=null || input.finishTopic()) {
            String homework=input.homework()==null ? defaultHomework(currentTopic(old.studentId())) : clean(input.homework());
            db.update("UPDATE students SET homework=? WHERE id=?",homework,old.studentId());
        }
        db.update("UPDATE lessons SET given_homework=(SELECT homework FROM students WHERE id=?) WHERE id=?",old.studentId(),id);
    }
    @Transactional
    public Lesson cancel(long id) {
        lockCalendar(); var old=rawLesson(id); individualOnly(old);
        if(old.status().equals("COMPLETED")) throw new ResponseStatusException(CONFLICT,"Завершённое занятие нельзя отменить");
        db.update("UPDATE lessons SET status='CANCELLED' WHERE id=?",id);
        resequenceStudent(old.studentId());
        return lesson(id);
    }
    @Transactional
    public void deleteLesson(long id) {
        lockCalendar(); var old=rawLesson(id); individualOnly(old);
        if(old.status().equals("COMPLETED")) throw new ResponseStatusException(CONFLICT,"Завершённое занятие нельзя удалить");
        db.update("DELETE FROM lessons WHERE id=?",id);
        db.update("DELETE FROM repeat_occurrences WHERE event_key=?",id);
        resequenceStudent(old.studentId());
    }
    public String calendarId() {return db.queryForObject("SELECT setting_value FROM crm_settings WHERE setting_name='calendar-id'",String.class);}
    public List<Topic> allTopics() { return db.query("SELECT * FROM topics ORDER BY student_id,position_no,id",topicMapper); }
    @Transactional public Student setPassed(long id,PassedInput p) {
        if(db.update("UPDATE students SET passed=? WHERE id=?",p.passed(),id)==0) throw new ResponseStatusException(NOT_FOUND,"Ученик не найден");
        return student(id);
    }
    @Transactional public Topic editTopic(long id,long tid,TopicInput p) {
        lockCalendar();
        if(db.update("UPDATE topics SET title=?,homework=? WHERE id=? AND student_id=? AND completed_at IS NULL",clean(p.title()),clean(p.homework()),tid,id)==0)
            throw new ResponseStatusException(CONFLICT,"Тема не найдена или уже пройдена");
        resequenceStudent(id); return one("SELECT * FROM topics WHERE id=?",topicMapper,tid);
    }
    private void individualOnly(Lesson row) {
        if(row.eventId()!=null) throw new ResponseStatusException(CONFLICT,"Откройте общую карточку занятия");
    }
    private List<Lesson> roster(long event) {
        var rows=db.query(LESSONS+" WHERE COALESCE(l.event_id,l.id)=? ORDER BY l.id",lessonMapper,event);
        if(rows.isEmpty()) throw new ResponseStatusException(NOT_FOUND,"Занятие не найдено");
        return rows;
    }
    public List<Team> teams() {
        var members=new HashMap<Long,List<Long>>();
        db.query("SELECT team_id,student_id FROM team_members ORDER BY team_id,student_id", (org.springframework.jdbc.core.RowCallbackHandler)rs->
          members.computeIfAbsent(rs.getLong(1),k->new ArrayList<>()).add(rs.getLong(2)));
        return db.query("SELECT id,name FROM teams ORDER BY name,id",(rs,n)->new Team(rs.getLong(1),rs.getString(2),members.getOrDefault(rs.getLong(1),List.of())));
    }
    @Transactional public long saveTeam(Long id,TeamInput p) {
        lockCalendar();
        if(new HashSet<>(p.studentIds()).size()!=p.studentIds().size()) throw new ResponseStatusException(BAD_REQUEST,"Повторяющиеся участники");
        if(sum("SELECT COUNT(*) FROM teams WHERE LOWER(name)=LOWER(?) AND id<>?",clean(p.name()),id==null?-1:id)>0) throw new ResponseStatusException(CONFLICT,"Такое название группы уже используется");
        for(long sid:p.studentIds()) if(!student(sid).active()) throw new ResponseStatusException(CONFLICT,"Выберите активных учеников");
        if(id==null) id=generatedId("INSERT INTO teams(name) VALUES(?)",clean(p.name()));
        else if(db.update("UPDATE teams SET name=? WHERE id=?",clean(p.name()),id)==0) throw new ResponseStatusException(NOT_FOUND,"Группа не найдена");
        db.update("DELETE FROM team_members WHERE team_id=?",id);
        for(long sid:p.studentIds()) db.update("INSERT INTO team_members(team_id,student_id) VALUES(?,?)",id,sid);
        return id;
    }
    @Transactional public long saveEvent(Long event,EventInput p) {
        lockCalendar();
        var previous=new LinkedHashMap<Long,Lesson>();
        if(event!=null) for(var l:roster(event)) {
            if(!l.status().equals("PLANNED")) throw new ResponseStatusException(CONFLICT,"Редактировать можно только запланированное занятие");
            previous.put(l.studentId(),l);
        }
        var duration=Duration.between(p.startsAt(),p.endsAt());
        if(duration.compareTo(Duration.ofMinutes(1))<0 || duration.compareTo(Duration.ofHours(12))>0) throw new ResponseStatusException(BAD_REQUEST,"Длительность: от 1 минуты до 12 часов");
        if(sum("SELECT COUNT(*) FROM lessons WHERE status<>'CANCELLED' AND starts_at<? AND ends_at>? AND COALESCE(event_id,id)<>?",p.endsAt(),p.startsAt(),event==null?-1:event)>0)
            throw new ResponseStatusException(CONFLICT,"Это время пересекается с другим занятием");
        var ids=new HashSet<Long>();
        var active=new HashSet<>(db.queryForList("SELECT id FROM students WHERE active=TRUE",Long.class));
        for(var m:p.members()) {
            if(!ids.add(m.studentId())) throw new ResponseStatusException(BAD_REQUEST,"Ученик выбран дважды");
            if(!active.contains(m.studentId()) && !previous.containsKey(m.studentId())) throw new ResponseStatusException(CONFLICT,"Выберите активных учеников");
        }
        for(var l:previous.values()) if(!ids.contains(l.studentId())) {
            db.update("DELETE FROM lessons WHERE id=?",l.id()); resequenceStudent(l.studentId());
        }
        for(var m:p.members()) {
            var old=previous.get(m.studentId());long id;
            if(old==null) {
                id=generatedId("INSERT INTO lessons(student_id,starts_at,ends_at,price_kopecks,notes,event_id) VALUES(?,?,?,?,?,?)",m.studentId(),p.startsAt(),p.endsAt(),kopecks(m.price()),clean(p.notes()),event);
                if(event==null) {event=id;db.update("UPDATE lessons SET event_id=? WHERE id=?",event,id);}
            } else {
                id=old.id();db.update("UPDATE lessons SET starts_at=?,ends_at=?,price_kopecks=?,notes=?,event_id=? WHERE id=?",p.startsAt(),p.endsAt(),kopecks(m.price()),clean(p.notes()),event,id);
            }
            if(!clean(p.topic()).isEmpty()) insertCalendarTopic(id,clean(p.topic()));
            resequenceStudent(m.studentId());
        }
        return event;
    }
    private record Slot(OffsetDateTime from,OffsetDateTime to) {}
    private String when(OffsetDateTime at) {
        return at.atZoneSameInstant(clock.getZone()).format(java.time.format.DateTimeFormatter.ofPattern("dd.MM.yyyy HH:mm"));
    }
    private OffsetDateTime shifted(OffsetDateTime first,int weeks) {
        var zone=clock.getZone();
        var anchor=first.atZoneSameInstant(zone);
        var wall=anchor.toLocalDateTime().plusWeeks(weeks);
        if(zone.getRules().getValidOffsets(wall).isEmpty()) throw new ResponseStatusException(BAD_REQUEST,
            "Время "+wall+" не существует в часовом поясе "+zone+". Измените время серии");
        return ZonedDateTime.ofLocal(wall,zone,anchor.getOffset()).toOffsetDateTime();
    }
    @Transactional
    public SeriesResult repeat(SeriesInput p) {
        lockCalendar();
        boolean individual=p.lesson()!=null;
        if(individual==(p.event()!=null) || (p.count()==null)==(p.until()==null))
            throw new ResponseStatusException(BAD_REQUEST,"Выберите один формат занятия и одно условие окончания повторов");
        var li=p.lesson(); var ev=p.event(); var previous=p.existingId();
        if(previous!=null && roster(previous).get(0).seriesId()!=null)
            throw new ResponseStatusException(CONFLICT,"Занятие уже входит в серию. Откройте календарь заново");
        var starts=individual?li.startsAt():ev.startsAt(); var ends=individual?li.endsAt():ev.endsAt();
        var anchor=starts.atZoneSameInstant(clock.getZone()).toLocalDate();
        long count=p.count()!=null?p.count():1+Math.floorDiv(java.time.temporal.ChronoUnit.DAYS.between(anchor,p.until()),7L*p.weeks());
        if(count<2 || count>104) throw new ResponseStatusException(BAD_REQUEST,"В серии должно быть от 2 до 104 занятий, включая первое");
        var slots=new ArrayList<Slot>();
        for(int i=0;i<count;i++) {
            var from=shifted(starts,i*p.weeks()); var to=shifted(ends,i*p.weeks());
            var duration=Duration.between(from,to);
            if(duration.compareTo(Duration.ofMinutes(1))<0 || duration.compareTo(Duration.ofHours(12))>0)
                throw new ResponseStatusException(BAD_REQUEST,"Проверьте длительность занятия "+when(from)+" (от 1 минуты до 12 часов)");
            if(sum("SELECT COUNT(*) FROM lessons WHERE status<>'CANCELLED' AND starts_at<? AND ends_at>? AND COALESCE(event_id,id)<>?",to,from,previous==null?-1:previous)>0)
                throw new ResponseStatusException(CONFLICT,"Время занято: "+when(from)+". Серия не сохранена");
            slots.add(new Slot(from,to));
        }
        // Preserve the ID when a pre-existing planned lesson becomes occurrence 1.
        long first=individual?(previous==null?createLesson(li):updateLesson(previous,li)).id():saveEvent(previous,ev);
        var members=individual?List.of(new Member(li.studentId(),li.price())):ev.members();
        String notes=clean(individual?li.notes():ev.notes());
        var custom=individual?(Boolean.FALSE.equals(li.autoTopic()) || li.autoTopic()==null && !clean(li.topic()).isEmpty()?clean(li.topic()):""):clean(ev==null?null:ev.topic());
        var customRows=new HashMap<Long,Set<Long>>();
        for(int i=0;i<slots.size();i++) {
            long key=first;
            if(i>0) {
                Long group=null;
                var slot=slots.get(i);
                for(var member:members) {
                    long id=generatedId("INSERT INTO lessons(student_id,starts_at,ends_at,price_kopecks,notes,event_id) VALUES(?,?,?,?,?,?)",
                        member.studentId(),slot.from(),slot.to(),kopecks(member.price()),notes,group);
                    if(group==null) {
                        key=id;
                        if(!individual) {group=id;db.update("UPDATE lessons SET event_id=? WHERE id=?",id,id);}
                    }
                    if(!custom.isEmpty()) customRows.computeIfAbsent(member.studentId(),x->new HashSet<>()).add(id);
                }
            }
            db.update("INSERT INTO repeat_occurrences(event_key,series_key,week_step,occurrence_no) VALUES(?,?,?,?)",key,first,p.weeks(),i+1);
        }
        for(var m:members) {
            if(!custom.isEmpty()) placeRepeatedTopic(m.studentId(),custom,customRows.get(m.studentId()));
            resequenceStudent(m.studentId());
        }
        return new SeriesResult(first,slots.size());
    }
    // A repeated manual topic needs an independent plan item at each date;
    // moving one shared topic ID would steal it from earlier occurrences.
    private void placeRepeatedTopic(long student,String title,Set<Long> newRows) {
        var pending=new ArrayList<>(pendingTopics(student));var planned=plannedLessons(student);
        for(int i=0;i<planned.size();i++) if(newRows.contains(planned.get(i).id())) {
            while(pending.size()<i) {
                long id=createTopic(student,"","",null);
                pending.add(new Topic(id,student,"","",null));
            }
            if(i<pending.size() && pending.get(i).title().equals(title)) continue;
            if(i<pending.size() && pending.get(i).title().isBlank()) {
                var old=pending.get(i);
                db.update("UPDATE topics SET title=? WHERE id=?",title,old.id());
                pending.set(i,new Topic(old.id(),student,title,old.homework(),null));
            } else {
                long id=createTopic(student,title,"",null);
                pending.add(i,new Topic(id,student,title,"",null));
            }
        }
        for(int i=0;i<pending.size();i++) db.update("UPDATE topics SET position_no=? WHERE id=?",i+1,pending.get(i).id());
    }
    @Transactional
    public int stopSeries(long series,long event) {
        lockCalendar();
        var keys=db.queryForList("SELECT occurrence_no FROM repeat_occurrences WHERE series_key=? AND event_key=?",Integer.class,series,event);
        if(keys.isEmpty()) throw new ResponseStatusException(NOT_FOUND,"Занятие не входит в указанную серию");
        String filter=" FROM lessons WHERE status='PLANNED' AND COALESCE(event_id,id) IN (SELECT event_key FROM repeat_occurrences WHERE series_key=? AND occurrence_no>=?)";
        var pupils=db.queryForList("SELECT DISTINCT student_id"+filter,Long.class,series,keys.get(0));
        int count=Math.toIntExact(sum("SELECT COUNT(DISTINCT COALESCE(event_id,id))"+filter,series,keys.get(0)));
        db.update("UPDATE lessons SET status='CANCELLED'"+filter.substring(" FROM lessons".length()),series,keys.get(0));
        for(var id:pupils) resequenceStudent(id);
        return count;
    }

    @Transactional public void finishEvent(long event,Attendance input) {
        lockCalendar();var rows=roster(event);
        if(rows.stream().anyMatch(l->l.status().equals("COMPLETED"))) return;
        if(rows.stream().anyMatch(l->!l.status().equals("PLANNED"))) throw new ResponseStatusException(CONFLICT,"Занятие отменено");
        if(rows.get(0).endsAt().toInstant().isAfter(clock.instant())) throw new ResponseStatusException(CONFLICT,"Занятие ещё не закончилось");
        var results=new HashMap<Long,Result>();
        for(var r:input.results()) if(results.put(r.studentId(),r)!=null) throw new ResponseStatusException(BAD_REQUEST,"Ученик указан дважды");
        if(results.size()!=rows.size() || rows.stream().anyMatch(l->!results.containsKey(l.studentId()))) throw new ResponseStatusException(CONFLICT,"Состав изменился. Откройте карточку заново");
        if(results.values().stream().noneMatch(Result::present)) throw new ResponseStatusException(BAD_REQUEST,"Если никто не пришёл, отмените занятие");
        for(var l:rows) {
            var r=results.get(l.studentId());
            if(r.present()) completeMember(l.id(),l,new CompleteInput(r.finishTopic(),r.homework(),r.topic()));
            else { db.update("UPDATE lessons SET status='CANCELLED',absent=TRUE WHERE id=?",l.id()); resequenceStudent(l.studentId()); }
        }
    }
    @Transactional public void removeEvent(long event,boolean delete) {
        lockCalendar();var rows=roster(event);
        if(rows.stream().anyMatch(l->l.status().equals("COMPLETED"))) throw new ResponseStatusException(CONFLICT,"Проведённое занятие хранится в истории");
        if(delete) { db.update("DELETE FROM lessons WHERE COALESCE(event_id,id)=?",event);db.update("DELETE FROM repeat_occurrences WHERE event_key=?",event); }
        else db.update("UPDATE lessons SET status='CANCELLED' WHERE COALESCE(event_id,id)=?",event);
        for(var l:rows) resequenceStudent(l.studentId());
    }

    private final RowMapper<Payment> paymentMapper=(rs,n)->new Payment(rs.getLong("id"),rs.getLong("student_id"),
        rs.getString("student_name"),rs.getObject("paid_on",LocalDate.class),money(rs.getLong("amount_kopecks")),rs.getString("comment"));
    private static final String PAYMENTS="SELECT p.*,s.full_name AS student_name FROM payments p JOIN students s ON s.id=p.student_id";
    public List<Payment> payments() { return db.query(PAYMENTS+" ORDER BY p.paid_on DESC,p.id DESC",paymentMapper); }
    public Payment addPayment(PaymentInput input) {
        student(input.studentId());
        if(input.paidOn().isAfter(LocalDate.now(clock))) throw new ResponseStatusException(BAD_REQUEST,"Дата оплаты не может быть в будущем");
        long id=generatedId("INSERT INTO payments(student_id,paid_on,amount_kopecks,comment) VALUES(?,?,?,?)",
            input.studentId(),input.paidOn(),kopecks(input.amount()),clean(input.comment()));
        return one(PAYMENTS+" WHERE p.id=?",paymentMapper,id);
    }
    public void deletePayment(long id) {
        if(db.update("DELETE FROM payments WHERE id=?",id)==0) throw new ResponseStatusException(NOT_FOUND,"Оплата не найдена");
    }
    @Transactional(readOnly=true, isolation=org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    public Stats stats(LocalDate from,LocalDate to) {
        if(from.isAfter(to)) throw new ResponseStatusException(BAD_REQUEST,"Начало периода позже окончания");
        var start=from.atStartOfDay(clock.getZone()).toOffsetDateTime();
        var end=to.plusDays(1).atStartOfDay(clock.getZone()).toOffsetDateTime();
        var rows=new ArrayList<StudentStats>();
        long received=0,charged=0,count=0,debt=0,advance=0;
        for(var pupil:students()) {
            long paid=sum("SELECT SUM(amount_kopecks) FROM payments WHERE student_id=? AND paid_on BETWEEN ? AND ?",pupil.id(),from,to);
            long billed=sum("SELECT SUM(price_kopecks) FROM lessons WHERE student_id=? AND status='COMPLETED' AND starts_at>=? AND starts_at<?",pupil.id(),start,end);
            long done=sum("SELECT COUNT(*) FROM lessons WHERE student_id=? AND status='COMPLETED' AND starts_at>=? AND starts_at<?",pupil.id(),start,end);
            received+=paid; charged+=billed; 
            long balance=kopecks(pupil.balance());
            if(balance<0) debt-=balance; else advance+=balance;
            rows.add(new StudentStats(pupil.id(),pupil.fullName(),money(paid),money(billed),pupil.balance(),done));
        }
        count=sum("SELECT COUNT(DISTINCT COALESCE(event_id,id)) FROM lessons WHERE status='COMPLETED' AND starts_at>=? AND starts_at<?",start,end);
        long planned=sum("SELECT COUNT(DISTINCT COALESCE(event_id,id)) FROM lessons WHERE status='PLANNED' AND starts_at>=? AND starts_at<?",start,end);
        return new Stats(from,to,money(received),money(charged),count,planned,money(debt),money(advance),rows);
    }
}
