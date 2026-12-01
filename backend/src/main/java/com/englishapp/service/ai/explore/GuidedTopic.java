package com.englishapp.service.ai.explore;

import com.englishapp.dto.AgentChatResponseDTO.Option;
import com.englishapp.service.ai.explore.GuidedLearningService.Step;
import java.util.List;
import java.util.Map;

/** 带学场景引用已经发布的绘本和配图。 */
public enum GuidedTopic {
    TRAIN("火车探险", "苹果坐上小火车", "再看看图，从最前面开始找。", "想一想，哪样东西能让苹果一路凉凉的？",
            "railway-logistics",
            scene("火车出发啦", "车头带着车厢往前走。火车也能帮我们把苹果送到远方。", 6),
            question("谁带着苹果往前走？", "看看蓝色火车，你能找到在最前面领路的那一部分吗？", 6, 0,
                    "车厢", "车头", "b"),
            question("换个地方看一看", "火车开过大桥，最前面那节负责拉车，后面的车厢跟着它。哪一节是车头？", 7, 0,
                    "最前面那节", "装苹果的车厢", "a"),
            scene("苹果坐上小火车", "找到车头啦！现在陪苹果坐一站小火车，读完回来告诉我发现了什么。", 4),
            question("到站后想一想", "欢迎回来！你还记得苹果坐火车时，装在什么里面吗？", 2, 2,
                    "保鲜箱", "书包", "a"),
            scene("火车探险完成", "你找到了车头，还记住了苹果装在保鲜箱里。我们下次再一起出发！", 10)),

    TURTLE("海龟探险", "小海龟回家", "找找妈妈身边游着的小海龟。", "想一想，发现危险后可以请谁来帮忙？",
            "ocean-station",
            scene("一起去看海", "蓝蓝的大海里住着海龟一家。我们去找找海龟妈妈和它的宝宝。", 1),
            question("谁住在大海里？", "仔细看海里的小动物，谁背着一块硬硬的壳？", 3, 1,
                    "小海龟", "小松鼠", "a"),
            question("看看安全游动的宝宝", "图里有个小伙伴背着圆圆的壳，用鳍划水。它是谁？", 6, 4,
                    "小鸟", "小海龟", "b"),
            scene("小海龟回家", "你找到了小海龟！听听它遇到了什么，故事听完再回来找我。", 1),
            question("遇到危险怎么做？", "发现小海龟被绳子缠住了，小朋友应该怎么办？", 5, 3,
                    "请大人帮忙", "自己跳下水", "a"),
            scene("海龟探险完成", "你认出了小海龟，也记住了遇到危险要请大人帮忙。三个宝宝都回家啦！", 7)),

    FOREST("森林邮局", "雨天森林邮局", "看桥边的红叉，再找找绿色标记。", "故事里的护林员可以帮助大家清理挡路的树枝。",
            "forest-mail",
            scene("森林邮局出发啦", "雨天也有包裹要送。出发前，先跟豆豆找一条安全的路。", 1),
            question("雨天走哪条路？", "图里的蓝桥挂着红叉，旁边还有一条标了绿色的小路。邮递员怎么走？", 2, 1,
                    "走过蓝桥", "走标了绿色的小路", "b"),
            question("红叉告诉我们什么？", "看到桥边的红色叉号，先停下看看。这个标记是让我们过去，还是提醒我们不能走？", 2, 1,
                    "不能走", "可以走", "a"),
            scene("雨天森林邮局", "找到安全路线了！跟着邮递员去送包裹，听完再回来找我。", 1),
            question("树枝挡路怎么办？", "森林小路被树枝挡住了，邮递员停下后请谁来帮忙？", 4, 3,
                    "护林员", "小兔子", "a"),
            scene("森林邮局任务完成", "你会看路标，还知道挡路时请护林员帮忙。三个包裹都送到啦！", 6));

    final String title;
    final String bookTitle;
    final String retryHint;
    final String retryRecap;
    private final String imageSeries;
    private final Map<Step, Scene> scenes;

    GuidedTopic(String title, String bookTitle, String retryHint, String retryRecap, String imageSeries,
                Scene intro, Scene question, Scene hint, Scene book, Scene recap, Scene done) {
        this.title = title;
        this.bookTitle = bookTitle;
        this.retryHint = retryHint;
        this.retryRecap = retryRecap;
        this.imageSeries = imageSeries;
        this.scenes = Map.of(Step.INTRO, intro, Step.QUESTION, question, Step.HINT, hint,
                Step.BOOK, book, Step.RECAP, recap, Step.DONE, done);
    }

    Scene scene(Step step) {
        return scenes.get(step);
    }

    String image(Scene scene) {
        return "/images/story/%s-%02d.jpg".formatted(imageSeries, scene.picture);
    }

    private static Scene scene(String title, String speech, int picture) {
        return new Scene(title, speech, picture, 0, List.of(), null);
    }

    private static Scene question(String title, String speech, int picture, int itemIndex, String first, String second,
                                  String correct) {
        return new Scene(title, speech, picture, itemIndex, List.of(new Option("a", first), new Option("b", second)), correct);
    }

    record Scene(String title, String speech, int picture, int itemIndex, List<Option> options, String correct) { }
}
