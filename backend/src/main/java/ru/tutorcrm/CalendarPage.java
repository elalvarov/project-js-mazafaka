package ru.tutorcrm;

import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;

@Controller
class CalendarPage {
    @GetMapping("/calendar-24h")
    public String fullDayCalendar() {
        return "forward:/index.html";
    }
}
