package com.englishapp.service;

import com.englishapp.dto.GameAccessDto;
import com.englishapp.dto.GameUnlockDto;
import java.time.LocalDate;

public interface GameAccessService {
    GameAccessDto getTodayAccess(Integer userId);
    GameAccessDto recordStudyTime(Integer userId, int seconds);
    GameAccessDto recordPendingStudyTime(Integer userId, Integer lessonId, int seconds);
    GameAccessDto recordPendingStudyTime(Integer userId, Integer lessonId, int seconds, String eventId);
    GameAccessDto recordPendingStudyTime(Integer userId, Integer lessonId, int seconds, String eventId, LocalDate date);
    GameUnlockDto unlockWithPassword(Integer userId, String password);
}
