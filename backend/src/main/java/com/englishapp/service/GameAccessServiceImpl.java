package com.englishapp.service;

import com.englishapp.domain.DailyStudyTime;
import com.englishapp.domain.StudyTimeEvent;
import com.englishapp.repository.StudyTimeEventRepository;
import com.englishapp.dto.GameAccessDto;
import com.englishapp.dto.GameUnlockDto;
import com.englishapp.repository.DailyStudyTimeRepository;
import com.englishapp.repository.LessonRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;

@Service
public class GameAccessServiceImpl implements GameAccessService {
    static final int REQUIRED_SECONDS = 300;
    private static final ZoneId STUDY_ZONE = ZoneId.of("Asia/Shanghai");
    private final ParentPasswordService passwords;
    private final StudyTimeEventRepository events;
    private final DailyStudyTimeRepository repository;
    private final LessonRepository lessons;
    private final Clock clock;

    public GameAccessServiceImpl(DailyStudyTimeRepository repository,
                                 LessonRepository lessons,
                                 ParentPasswordService passwords, StudyTimeEventRepository events, Clock clock) {
        this.repository = repository;
        this.lessons = lessons;
        this.passwords = passwords;
        this.events = events;
        this.clock = clock.withZone(STUDY_ZONE);
    }

    @Override
    @Transactional
    public GameAccessDto recordPendingStudyTime(Integer userId, Integer lessonId, int seconds) {
        return recordPendingStudyTime(userId, lessonId, seconds, null);
    }

    @Override
    @Transactional
    public GameAccessDto recordPendingStudyTime(Integer userId, Integer lessonId, int seconds, String eventId) {
        return recordPendingStudyTime(userId, lessonId, seconds, eventId, null);
    }

    @Override
    @Transactional
    public GameAccessDto recordPendingStudyTime(Integer userId, Integer lessonId, int seconds, String eventId, LocalDate date) {
        if (seconds < 1 || seconds > 30) throw new IllegalArgumentException("每次学习时长须为1至30秒");
        if (lessonId == null || !lessons.existsById(lessonId)) throw new IllegalArgumentException("课时不存在");
        LocalDate today = LocalDate.now(clock);
        LocalDate studyDate = date == null ? today : date;
        if (studyDate.isAfter(today)) throw new IllegalArgumentException("学习日期不能晚于今天");
        String id = eventId == null ? java.util.UUID.randomUUID().toString() : eventId;
        StudyTimeEvent existing = events.findById(id).orElse(null);
        if (existing != null) {
            if (!existing.getUserId().equals(userId) || !existing.getLessonId().equals(lessonId)
                    || existing.getSeconds() != seconds || (date != null && !studyDate.equals(existing.getStudyDate()))) {
                throw new IllegalArgumentException("计时事件与原请求不一致");
            }
            return getTodayAccess(userId);
        }
        StudyTimeEvent event = new StudyTimeEvent();
        event.setId(id);
        event.setUserId(userId);
        event.setLessonId(lessonId);
        event.setStudyDate(studyDate);
        event.setSeconds(seconds);
        events.save(event);
        GameAccessDto access = creditStudyTime(userId, studyDate, seconds);
        return studyDate.equals(today) ? access : getTodayAccess(userId);
    }

    @Override
    public GameAccessDto getTodayAccess(Integer userId) {
        DailyStudyTime record = repository.findByUserIdAndStudyDate(userId, LocalDate.now(clock)).orElse(null);
        return toAccess(record == null ? 0 : record.getSeconds(), record != null && Boolean.TRUE.equals(record.getParentUnlocked()));
    }

    @Override
    @Transactional
    public GameAccessDto recordStudyTime(Integer userId, int seconds) {
        return creditStudyTime(userId, LocalDate.now(clock), seconds);
    }

    private GameAccessDto creditStudyTime(Integer userId, LocalDate date, int seconds) {
        DailyStudyTime record = repository.findByUserIdAndStudyDate(userId, date)
                .orElseGet(() -> newRecord(userId, date));
        record.setSeconds(Math.min(REQUIRED_SECONDS, record.getSeconds() + seconds));
        record.setUpdatedAt(LocalDateTime.now(clock));
        repository.save(record);
        return toAccess(record.getSeconds(), Boolean.TRUE.equals(record.getParentUnlocked()));
    }

    @Override
    @Transactional
    public GameUnlockDto unlockWithPassword(Integer userId, String password) {
        // 密码错误或锁定时 verify 直接抛 AuthException,不会走到下面的写库逻辑
        passwords.verify(password);
        LocalDate today = LocalDate.now(clock);
        DailyStudyTime record = repository.findByUserIdAndStudyDate(userId, today)
                .orElseGet(() -> newRecord(userId, today));
        record.setParentUnlocked(true);
        record.setUpdatedAt(LocalDateTime.now(clock));
        repository.save(record);
        GameAccessDto access = toAccess(record.getSeconds(), true);
        return new GameUnlockDto(true, "今日游戏已解锁", access);
    }

    private DailyStudyTime newRecord(Integer userId, LocalDate date) {
        DailyStudyTime record = new DailyStudyTime();
        record.setUserId(userId);
        record.setStudyDate(date);
        record.setSeconds(0);
        return record;
    }

    private GameAccessDto toAccess(int seconds, boolean parentUnlocked) {
        int studied = Math.min(seconds, REQUIRED_SECONDS);
        return new GameAccessDto(studied, REQUIRED_SECONDS,
                Math.max(0, REQUIRED_SECONDS - studied), parentUnlocked || studied >= REQUIRED_SECONDS);
    }
}
