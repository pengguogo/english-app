package com.englishapp.service;

import com.englishapp.common.ResultCode;
import com.englishapp.security.AuthException;

import com.englishapp.domain.DailyStudyTime;
import com.englishapp.dto.GameAccessDto;
import com.englishapp.dto.GameUnlockDto;
import com.englishapp.repository.DailyStudyTimeRepository;
import com.englishapp.repository.LessonRepository;
import com.englishapp.repository.LessonStudySessionRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.Mock;
import org.mockito.MockitoAnnotations;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.Optional;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class GameAccessServiceImplTest {
    private static final LocalDate TODAY = LocalDate.of(2026, 12, 2);
    private static final Clock CLOCK = Clock.fixed(Instant.parse("2026-12-01T16:00:05Z"), ZoneOffset.UTC);
    @Mock
    private DailyStudyTimeRepository repository;
    @Mock
    private LessonStudySessionRepository sessions;
    @Mock
    private LessonRepository lessons;
    @Mock private ParentPasswordService passwords;
    @Mock private com.englishapp.repository.StudyTimeEventRepository events;
    private GameAccessServiceImpl service;

    @BeforeEach
    void setUp() {
        MockitoAnnotations.openMocks(this);
        service = new GameAccessServiceImpl(repository, lessons, passwords, events, CLOCK);
    }

    @Test
    void should_保持锁定_当_今日学习不足五分钟() {
        DailyStudyTime record = studyTime(299);
        when(repository.findByUserIdAndStudyDate(1, TODAY))
                .thenReturn(Optional.of(record));

        GameAccessDto access = service.getTodayAccess(1);

        assertFalse(access.unlocked());
        assertEquals(1, access.remainingSeconds());
    }

    @Test
    void should_解锁游戏_当_累计学习达到五分钟() {
        DailyStudyTime record = studyTime(299);
        when(repository.findByUserIdAndStudyDate(1, TODAY))
                .thenReturn(Optional.of(record));

        GameAccessDto access = service.recordStudyTime(1, 1);

        assertTrue(access.unlocked());
        assertEquals(300, access.studiedSeconds());
        verify(repository).save(record);
    }

    @Test
    void should_新建今日记录_当_首次学习() {
        when(repository.findByUserIdAndStudyDate(1, TODAY))
                .thenReturn(Optional.empty());

        GameAccessDto access = service.recordStudyTime(1, 15);

        assertEquals(15, access.studiedSeconds());
        verify(repository).save(any(DailyStudyTime.class));
    }

    @Test
    void should_直接累计时长_当_复习尚未通过() {
        when(lessons.existsById(7)).thenReturn(true);
        when(sessions.findByUserIdAndLessonIdAndStudyDate(1, 7, TODAY)).thenReturn(Optional.empty());
        when(repository.findByUserIdAndStudyDate(1, TODAY)).thenReturn(Optional.empty());

        GameAccessDto access = service.recordPendingStudyTime(1, 7, 15);

        assertFalse(access.unlocked());
        assertEquals(15, access.studiedSeconds());
        verifyNoInteractions(sessions);
        verify(repository).save(any());
    }

    @Test
    void should_密码解锁今日游戏_当_密码正确() {
        DailyStudyTime record = studyTime(30);
        when(repository.findByUserIdAndStudyDate(1, TODAY))
                .thenReturn(Optional.of(record));

        when(passwords.verify("246810")).thenReturn(true);
        GameUnlockDto result = service.unlockWithPassword(1, "246810");

        assertTrue(result.success());
        assertTrue(result.access().unlocked());
        assertEquals(30, record.getSeconds());
        assertTrue(record.getParentUnlocked());
        verifyNoInteractions(events);
        verify(repository).save(record);
    }

    @Test
    void should_拒绝解锁且不写库_当_密码错误() {
        when(passwords.verify("123456")).thenThrow(new AuthException(ResultCode.PARENT_PASSWORD_WRONG));

        assertThrows(AuthException.class, () -> service.unlockWithPassword(1, "123456"));

        verify(repository, never()).save(any());
    }

    @Test
    void should_拒绝解锁且不写库_当_账号已锁定() {
        when(passwords.verify("246810")).thenThrow(new AuthException(ResultCode.ACCOUNT_LOCKED));

        assertThrows(AuthException.class, () -> service.unlockWithPassword(1, "246810"));

        verify(repository, never()).save(any());
    }

    @Test
    void should_不重复累加_当_计时事件重试() {
        var event = new com.englishapp.domain.StudyTimeEvent();
        event.setUserId(1); event.setLessonId(7); event.setSeconds(8);
        when(lessons.existsById(7)).thenReturn(true);
        when(events.findById("same-event")).thenReturn(Optional.of(event));
        when(repository.findByUserIdAndStudyDate(1, TODAY)).thenReturn(Optional.empty());
        service.recordPendingStudyTime(1, 7, 8, "same-event");
        verify(events, never()).save(any());
        verifyNoInteractions(sessions);
    }

    @Test
    void should_保留实际时长且结算尾段_当_复习已通过() {
        var session = new com.englishapp.domain.LessonStudySession();
        session.setPassed(true); session.setPendingSeconds(0);
        when(lessons.existsById(7)).thenReturn(true);
        when(sessions.findByUserIdAndLessonIdAndStudyDate(1, 7, TODAY)).thenReturn(Optional.of(session));
        when(repository.findByUserIdAndStudyDate(1, TODAY)).thenReturn(Optional.of(studyTime(300)));
        var access = service.recordPendingStudyTime(1, 7, 8, "tail-event");
        assertTrue(access.unlocked());
        verify(events).save(argThat(e -> e.getSeconds() == 8));
        verify(repository).save(any());
    }

    @Test
    void should_直接解锁并保留完整事件时长_当_未复习且累计超过五分钟() {
        when(lessons.existsById(7)).thenReturn(true);
        when(repository.findByUserIdAndStudyDate(1, TODAY))
                .thenReturn(Optional.of(studyTime(290)));

        GameAccessDto access = service.recordPendingStudyTime(1, 7, 20, "learning-event");

        assertTrue(access.unlocked());
        assertEquals(300, access.studiedSeconds());
        verify(events).save(argThat(event -> event.getSeconds() == 20));
        verifyNoInteractions(sessions);
    }

    @Test
    void should_拒绝计时_当_秒数无效或事件被改写() {
        assertThrows(IllegalArgumentException.class, () -> service.recordPendingStudyTime(1, 7, 0));
        assertThrows(IllegalArgumentException.class, () -> service.recordPendingStudyTime(1, 7, 31));
        assertThrows(IllegalArgumentException.class, () -> service.recordPendingStudyTime(1, 999, 8));
        when(lessons.existsById(7)).thenReturn(true);
        var event = new com.englishapp.domain.StudyTimeEvent();
        event.setUserId(1); event.setLessonId(7); event.setSeconds(8);
        when(events.findById("same-event")).thenReturn(Optional.of(event));
        assertThrows(IllegalArgumentException.class, () -> service.recordPendingStudyTime(1, 7, 9, "same-event"));
        verify(events, never()).save(any());
    }

    @Test
    void should_按原日期累计且今日仍锁定_当_离线时长跨日补传() {
        LocalDate yesterday = TODAY.minusDays(1);
        var previous = studyTime(299);
        previous.setStudyDate(yesterday);
        when(lessons.existsById(7)).thenReturn(true);
        when(repository.findByUserIdAndStudyDate(1, yesterday)).thenReturn(Optional.of(previous));

        var access = service.recordPendingStudyTime(1, 7, 1, "late-event", yesterday);

        assertFalse(access.unlocked());
        assertEquals(0, access.studiedSeconds());
        assertEquals(300, previous.getSeconds());
        verify(events).save(argThat(event -> yesterday.equals(event.getStudyDate())));
        verify(repository).save(previous);
    }

    @Test
    void should_拒绝入账_当_学习日期晚于北京时间今天() {
        when(lessons.existsById(7)).thenReturn(true);
        assertThrows(IllegalArgumentException.class,
                () -> service.recordPendingStudyTime(1, 7, 1, "future-event", TODAY.plusDays(1)));
        verify(events, never()).save(any());
    }

    private DailyStudyTime studyTime(int seconds) {
        DailyStudyTime record = new DailyStudyTime();
        record.setUserId(1);
        record.setStudyDate(TODAY);
        record.setSeconds(seconds);
        return record;
    }
}
