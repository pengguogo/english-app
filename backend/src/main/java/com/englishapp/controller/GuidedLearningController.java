package com.englishapp.controller;

import com.englishapp.common.Result;
import com.englishapp.repository.GuardianConsentRepository;
import com.englishapp.security.CurrentChild;
import com.englishapp.service.AuthService;
import com.englishapp.service.ai.explore.GuidedLearningService;
import com.englishapp.service.ai.explore.GuidedLearningService.Action;
import com.englishapp.service.ai.explore.GuidedLearningService.Run;
import com.englishapp.service.ai.explore.GuidedLearningService.Screen;
import com.englishapp.service.ai.explore.GuidedLearningService.Turn;
import com.englishapp.service.ai.explore.GuidedTopic;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.io.Serializable;
import java.util.EnumMap;
import java.util.Objects;
import java.util.UUID;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.util.WebUtils;

@RestController
@RequestMapping("/api/v1/agent/journey")
public class GuidedLearningController {
    private static final String KEY = GuidedLearningController.class.getName();
    private final CurrentChild current;
    private final GuardianConsentRepository consents;
    private final GuidedLearningService guide;

    public GuidedLearningController(CurrentChild current, GuardianConsentRepository consents, GuidedLearningService guide) {
        this.current = current;
        this.consents = consents;
        this.guide = guide;
    }

    @GetMapping
    public Result<Screen> state(@RequestParam(required = false) GuidedTopic topic, HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        if (session == null) return Result.success(null);
        synchronized (WebUtils.getSessionMutex(session)) {
            Journeys state = journeys(session, identity());
            return Result.success(guide.screen(topic == null ? state.active() : state.runs.get(topic)));
        }
    }

    public record StepRequest(@NotNull Action action, UUID revision, @Size(max = 4) String option,
                              GuidedTopic topic) { }

    @PostMapping
    public Result<Screen> act(@Valid @RequestBody StepRequest body, HttpServletRequest request) {
        HttpSession session = request.getSession();
        synchronized (WebUtils.getSessionMutex(session)) {
            Identity id = identity();
            Journeys state = journeys(session, id);
            Run next = advance(state, body);
            if (next != null) session.setAttribute(KEY, state);
            return Result.success(guide.screen(next));
        }
    }

    private Run advance(Journeys state, StepRequest body) {
        Run active = state.active();
        if (body.action == Action.SELECT) {
            UUID revision = active == null ? null : active.revision();
            if (body.topic != null && Objects.equals(revision, body.revision)) {
                Run selected = state.runs.computeIfAbsent(body.topic,
                        topic -> guide.start(topic, state.identity.childId, state.identity.recordingFamily));
                state.selected = body.topic;
                return selected;
            }
            return active;
        }
        boolean returning = body.action == Action.RETURN && body.topic != null;
        Run current = returning ? state.runs.get(body.topic) : active;
        Run next = guide.advance(current, new Turn(body.action, body.revision, body.option),
                state.identity.childId, state.identity.recordingFamily);
        if (next != null && next != current) {
            state.runs.put(next.topic(), next);
            state.selected = next.topic();
        }
        return next;
    }

    static void confirmGuestReview(HttpSession session, int lessonId) {
        if (session == null) return;
        synchronized (WebUtils.getSessionMutex(session)) {
            if (session.getAttribute(KEY) instanceof Journeys state) {
                state.runs.replaceAll((topic, run) -> GuidedLearningService.confirmGuestReview(run, lessonId));
            }
        }
    }

    private record Identity(Integer childId, Long recordingFamily) implements Serializable { }

    private static final class Journeys implements Serializable {
        private final Identity identity;
        private final EnumMap<GuidedTopic, Run> runs = new EnumMap<>(GuidedTopic.class);
        private GuidedTopic selected;

        private Journeys(Identity identity) {
            this.identity = identity;
        }

        private Run active() {
            return runs.get(selected);
        }
    }

    private Identity identity() {
        Integer child = current.currentChildId().orElse(null);
        Long family = child == null ? null : current.requireFamilyId();
        Long recordingFamily = family != null && consents.existsByFamilyIdAndConsentVersion(family, AuthService.CONSENT_VERSION)
                ? family : null;
        return new Identity(child, recordingFamily);
    }

    private Journeys journeys(HttpSession session, Identity id) {
        if (session.getAttribute(KEY) instanceof Journeys state && state.identity.equals(id)) return state;
        session.removeAttribute(KEY);
        return new Journeys(id);
    }
}
