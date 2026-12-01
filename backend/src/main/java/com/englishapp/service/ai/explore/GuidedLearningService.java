package com.englishapp.service.ai.explore;

import com.englishapp.domain.UserProgress;
import com.englishapp.domain.enums.ProgressStatus;
import com.englishapp.dto.AgentChatResponseDTO;
import com.englishapp.dto.AgentChatResponseDTO.Explain;
import com.englishapp.dto.AgentChatResponseDTO.Option;
import com.englishapp.dto.AgentChatResponseDTO.Quiz;
import com.englishapp.repository.UserProgressRepository;
import com.englishapp.service.ai.record.AgentRecordService;
import java.io.Serializable;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class GuidedLearningService {
    private final JdbcTemplate jdbc;
    private final UserProgressRepository progress;
    private final AgentRecordService records;

    public GuidedLearningService(JdbcTemplate jdbc, UserProgressRepository progress, AgentRecordService records) {
        this.jdbc = jdbc;
        this.progress = progress;
        this.records = records;
    }

    public enum Action { START, SELECT, NEXT, ANSWER, RETURN }
    public enum Step { INTRO, QUESTION, HINT, BOOK, RECAP, DONE }

    public record Turn(Action action, UUID revision, String option) { }

    public record Run(Integer childId, Long recordingFamily, GuidedTopic topic, Step step, UUID revision,
                      Long recordId, Book book, String feedback) implements Serializable { }

    public record Book(int unitId, int lessonId, LocalDateTime previousCompletion, boolean guestReviewed) implements Serializable { }

    public record Screen(GuidedTopic topic, Step step, UUID revision, int lessonId, String title, String speech,
                         String image, List<Option> options, String feedback, BookLink book) { }

    public record BookLink(int unitId, int lessonId, boolean readyToReturn) { }

    /** 旧页面的重复提交只返回当前状态，不再次答题或完成活动。 */
    @Transactional
    public Run advance(Run run, Turn turn, Integer childId, Long recordingFamily) {
        if (turn.action() == Action.START && (run == null || run.step == Step.DONE && matches(run, turn))) {
            return start(run == null ? GuidedTopic.TRAIN : run.topic, childId, recordingFamily);
        }
        if (run == null || !matches(run, turn)) return run;
        return switch (turn.action()) {
            case START, SELECT -> run;
            case NEXT -> run.step == Step.INTRO ? enterQuestion(run, Step.QUESTION) : run;
            case ANSWER -> answer(run, turn.option());
            case RETURN -> run.step == Step.BOOK && bookCompleted(run) ? enterQuestion(run, Step.RECAP) : run;
        };
    }

    public Run start(GuidedTopic topic, Integer childId, Long recordingFamily) {
        return new Run(childId, recordingFamily, topic, Step.INTRO, UUID.randomUUID(), null, findBook(topic), null);
    }

    private static boolean matches(Run run, Turn turn) {
        return run.revision.equals(turn.revision());
    }

    private Run answer(Run run, String option) {
        var scene = run.topic.scene(run.step);
        if (scene.options().stream().noneMatch(o -> o.id().equals(option))) return run;
        boolean correct = scene.correct().equals(option);
        if (run.recordId != null) {
            records.recordAnswer(run.childId, run.recordId, run.revision.toString(), option, correct);
        }
        return switch (run.step) {
            case QUESTION -> correct ? toBook(run) : enterQuestion(run, Step.HINT);
            case HINT -> correct ? toBook(run) : retry(run, run.topic.retryHint);
            case RECAP -> correct ? move(run, Step.DONE, run.book) : retry(run, run.topic.retryRecap);
            default -> run;
        };
    }

    private Run enterQuestion(Run run, Step step) {
        Run next = move(run, step, run.book);
        if (run.recordingFamily == null) return next;
        // 使用现有课程学习项的主题与复习建议，固定引导内容不调用模型。
        var scene = run.topic.scene(step);
        int lessonId = run.topic == GuidedTopic.TRAIN ? 44 : run.book.lessonId;
        var response = new AgentChatResponseDTO(AgentChatResponseDTO.Type.EXPLAIN, scene.speech(),
                new Explain(scene.title(), scene.speech(), run.topic.image(scene), AgentChatResponseDTO.Source.LESSON,
                        lessonId, scene.itemIndex()),
                new Quiz(scene.title(), scene.options(), next.revision.toString()), List.of(), List.of(), null, false);
        Long id = records.recordChat(run.recordingFamily, run.childId, run.recordId,
                (step == Step.RECAP ? "回到豆豆，复习" : "参加") + run.topic.title, lessonId, response);
        return new Run(next.childId, next.recordingFamily, next.topic, next.step, next.revision, id, next.book, next.feedback);
    }

    private Book findBook(GuidedTopic topic) {
        return jdbc.queryForObject("""
                SELECT u.id AS unit_id, l.id AS lesson_id FROM lesson l JOIN unit u ON u.id = l.unit_id
                JOIN theme t ON t.id = u.theme_id
                WHERE t.name = '绘本小火车' AND u.name = ?
                  AND l.sort_order = 1 AND l.type = 'READING'
                """, (rs, row) -> new Book(rs.getInt("unit_id"), rs.getInt("lesson_id"), null, false), topic.bookTitle);
    }

    private Run toBook(Run run) {
        Book book = run.book;
        var previous = completion(run.childId, book.lessonId);
        return move(run, Step.BOOK, new Book(book.unitId, book.lessonId, previous, false));
    }

    public static Run confirmGuestReview(Run run, int lessonId) {
        if (run == null || run.childId != null || run.step != Step.BOOK || run.book.lessonId != lessonId) return run;
        return new Run(run.childId, run.recordingFamily, run.topic, run.step, run.revision, run.recordId,
                new Book(run.book.unitId, lessonId, null, true), run.feedback);
    }

    private boolean bookCompleted(Run run) {
        if (run.childId == null) return run.book.guestReviewed;
        LocalDateTime completed = completion(run.childId, run.book.lessonId);
        return completed != null && !Objects.equals(completed, run.book.previousCompletion);
    }

    private LocalDateTime completion(Integer childId, int lessonId) {
        if (childId == null) return null;
        return progress.findByUserIdAndLessonId(childId, lessonId)
                .filter(p -> p.getStatus() == ProgressStatus.COMPLETED)
                .map(UserProgress::getCompletedAt).orElse(null);
    }

    private static Run move(Run run, Step step, Book book) {
        return new Run(run.childId, run.recordingFamily, run.topic, step, UUID.randomUUID(), run.recordId, book, null);
    }

    private static Run retry(Run run, String feedback) {
        // 同一道题保留记录键，修正答案也只记录第一次作答。
        return new Run(run.childId, run.recordingFamily, run.topic, run.step, run.revision, run.recordId, run.book, feedback);
    }

    public Screen screen(Run run) {
        if (run == null) return null;
        var scene = run.topic.scene(run.step);
        var book = run.step == Step.BOOK ? new BookLink(run.book.unitId, run.book.lessonId, bookCompleted(run)) : null;
        return new Screen(run.topic, run.step, run.revision, run.book.lessonId, scene.title(), scene.speech(), run.topic.image(scene),
                scene.options(), run.feedback, book);
    }
}
