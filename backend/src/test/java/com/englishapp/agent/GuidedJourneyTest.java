package com.englishapp.agent;

import com.englishapp.security.IntegrationTestBase;
import com.fasterxml.jackson.databind.JsonNode;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpSession;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class GuidedJourneyTest extends IntegrationTestBase {
    private static final String JOURNEY = "/api/v1/agent/journey";

    @ParameterizedTest
    @CsvSource({"TURTLE,b,b,小海龟回家", "FOREST,a,a,雨天森林邮局"})
    void should_完成新主题绘本后返回对应回顾_当_游客从提示题继续(String topic, String wrong, String hintAnswer,
                                                               String bookTitle) throws Exception {
        var session = new MockHttpSession();
        JsonNode intro = act(session, Map.of("action", "SELECT", "topic", topic));
        assertThat(intro.path("step").asText()).isEqualTo("INTRO");
        JsonNode question = act(session, Map.of("action", "NEXT", "revision", revision(intro)));
        JsonNode hint = act(session, Map.of("action", "ANSWER", "revision", revision(question), "option", wrong));
        assertThat(hint.path("step").asText()).isEqualTo("HINT");

        JsonNode book = act(session, Map.of("action", "ANSWER", "revision", revision(hint), "option", hintAnswer));
        assertThat(book.path("title").asText()).isEqualTo(bookTitle);
        int lessonId = book.path("book").path("lessonId").asInt();
        assertThat(lessonId).isPositive().isEqualTo(intro.path("lessonId").asInt());
        var arrival = Map.of("action", "RETURN", "topic", topic, "revision", revision(book));
        assertThat(act(session, arrival).path("step").asText()).isEqualTo("BOOK");
        mockMvc.perform(get(JOURNEY).session(session).param("topic", topic))
                .andExpect(jsonPath("$.data.book.readyToReturn").value(false));
        act(session, Map.of("action", "SELECT", "topic", "TRAIN", "revision", revision(book)));
        mockMvc.perform(post("/api/v1/lessons/{lessonId}/review", lessonId).session(session).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON).content(json(Map.of("answers", List.of(0, 1, 2, 0, 1, 2)))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.passed").value(true));
        mockMvc.perform(get(JOURNEY).session(session).param("topic", topic))
                .andExpect(jsonPath("$.data.revision").value(revision(book)))
                .andExpect(jsonPath("$.data.book.readyToReturn").value(true));
        mockMvc.perform(get(JOURNEY).session(session)).andExpect(jsonPath("$.data.topic").value("TRAIN"));

        JsonNode recap = act(session, arrival);
        assertThat(recap.path("step").asText()).isEqualTo("RECAP");
        assertThat(recap.path("topic").asText()).isEqualTo(topic);
        JsonNode done = act(session, Map.of("action", "ANSWER", "revision", revision(recap), "option", "a"));
        assertThat(done.path("step").asText()).isEqualTo("DONE");
        assertThat(act(session, Map.of("action", "START", "revision", revision(done))).path("topic").asText())
                .isEqualTo(topic);
    }

    @Test
    void should_保留各主题的进度并忽略旧页面作答_当_切换带学任务() throws Exception {
        var session = new MockHttpSession();
        JsonNode train = act(session, Map.of("action", "START"));
        JsonNode trainQuestion = act(session, Map.of("action", "NEXT", "revision", revision(train)));
        JsonNode turtle = act(session, Map.of("action", "SELECT", "topic", "TURTLE", "revision", revision(trainQuestion)));
        assertThat(act(session, Map.of("action", "ANSWER", "revision", revision(trainQuestion), "option", "b")))
                .isEqualTo(turtle);
        assertThat(act(session, Map.of("action", "SELECT", "topic", "TRAIN", "revision", revision(turtle))))
                .isEqualTo(trainQuestion);
        mockMvc.perform(get(JOURNEY).session(session)).andExpect(jsonPath("$.data.step").value("QUESTION"));
    }

    private JsonNode act(MockHttpSession session, Map<String, String> body) throws Exception {
        return data(mockMvc.perform(post(JOURNEY).session(session).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON).content(json(body)))
                .andExpect(status().isOk()).andReturn());
    }

    private String revision(JsonNode screen) {
        return screen.path("revision").asText();
    }
}
