#!/usr/bin/env python3
"""
國中 2000 單字漫畫館｜字庫建置與主題分類腳本

資料來源：
1. /home/antigravity/chick_vocab_comic/index.html 內的「會考 1200 字」（1,316 筆）作為基底
2. 透過 gh CLI 取得教育部 108 課綱國中英語 2000 字詞表（基礎 1200 + 進階 800）
3. 以原 repo index.html 內的 14,540 筆已補齊 IPA 與漫畫對話的字庫做交叉對映
4. 為其餘 64 個基礎功能詞與台灣國中生活詞補上手寫 IPA、詞性、釋義與雙角色漫畫對話
5. 為全部單字進行 12 大生活與學科主題分類，輸出 data/junior_2000.json 與 data/junior_2000.csv
"""

from __future__ import annotations

import base64
import csv
import json
import pathlib
import re
import subprocess
from collections import Counter

PROJECT_ROOT = pathlib.Path("/home/antigravity/junior-vocab-2000")
REF_HTML = pathlib.Path("/home/antigravity/chick_vocab_comic/index.html")
DATA_DIR = PROJECT_ROOT / "data"

# 64 個原 repo index.html 尚未收錄的 108 課綱國中基礎／進階單字（完整手寫資料）
HANDCRAFTED_64: dict[str, dict[str, str]] = {
    "a": {
        "word": "a", "ipa": "/ə/", "pos": "art.", "meaning": "一個（用於子音音素開頭的單數可數名詞前）",
        "secondary": "每一（如 once a week 一週一次）",
        "commonQEn": "Do you have a pen I can borrow for math class?",
        "commonQZh": "你有「一支」筆可以借我上數學課嗎？",
        "commonAEn": "I have a pencil, a snack, and a strong wish to go home.",
        "commonAZh": "我有一支鉛筆、一包零食，還有一個想回家的強烈願望。",
        "qEn": "How often do you clean your desk?",
        "qZh": "你多久整理一次書桌？",
        "aEn": "About once a year—right before the big holiday!",
        "aZh": "大概「一年一次」——就在大連假之前！",
    },
    "an": {
        "word": "an", "ipa": "/æn/", "pos": "art.", "meaning": "一個（用於母音音素開頭的名詞前）",
        "secondary": "注意看發音而非字母，如 an hour、an honest boy",
        "commonQEn": "Would you like an apple or an orange after lunch?",
        "commonQZh": "午餐後你想吃「一顆」蘋果還是「一顆」柳丁？",
        "commonAEn": "Give me an apple, and maybe an extra nap too.",
        "commonAZh": "給我一顆蘋果，順便再多給我「一場」午睡吧。",
        "qEn": "Wait—why do we say an hour instead of a hour?",
        "qZh": "等等——為什麼我們說 an hour 而不是 a hour？",
        "aEn": "Because the 'h' is silent, just like me during pop quizzes!",
        "aZh": "因為 h 不發音，就像我在隨堂考時一樣安靜！",
    },
    "the": {
        "word": "the", "ipa": "/ðə/", "pos": "art.", "meaning": "這、那（定冠詞，指特定的人事物）",
        "secondary": "用在獨一無二的事物（the sun）、樂器（play the piano）與最高級前",
        "commonQEn": "Did you close the window before leaving the classroom?",
        "commonQZh": "離開教室前你有把「那扇」窗戶關好嗎？",
        "commonAEn": "I closed the window, the door, and my textbook!",
        "commonAZh": "我關了窗戶、關了門，還順便把課本也關起來了！",
        "qEn": "Can you play the piano for the school music show?",
        "qZh": "你能在學校音樂表演彈鋼琴嗎？",
        "aEn": "I can press the keys, though the song might sound like a storm.",
        "aZh": "我可以按琴鍵，不過那首歌聽起來可能會像暴風雨。",
    },
    "a few": {
        "word": "a few", "ipa": "/ə fjuː/", "pos": "phr.", "meaning": "一些、幾個（接可數名詞複數，表肯定）",
        "secondary": "對比 few（幾乎沒有，表否定）與 a little（接不可數名詞）",
        "commonQEn": "There are still a few cookies left in the box.",
        "commonQZh": "盒子裡還剩下「幾塊」餅乾喔。",
        "commonAEn": "Give me a few seconds and there will be zero left!",
        "commonAZh": "給我幾秒鐘，它們馬上就會變成零塊！",
        "qEn": "How many pages of homework do you have left?",
        "qZh": "你還剩幾頁作業沒寫？",
        "aEn": "Just a few pages—okay, maybe a few chapters.",
        "aZh": "就幾頁而已——好啦，也許是幾個章節。",
    },
    "a little": {
        "word": "a little", "ipa": "/ə ˈlɪt.əl/", "pos": "phr.", "meaning": "一點點（接不可數名詞，表肯定）",
        "secondary": "也可當副詞修飾形容詞或比較級（a little tired 有點累）",
        "commonQEn": "Would you like a little milk in your black tea?",
        "commonQZh": "你的紅茶要加「一點點」牛奶嗎？",
        "commonAEn": "Yes, a little milk and a lot of boba pearls, please!",
        "commonAZh": "好喔，加一點牛奶，再加超多珍珠！",
        "qEn": "Are you nervous about the English listening test?",
        "qZh": "你對英文聽力測驗會緊張嗎？",
        "aEn": "Just a little—until the recording speaks at rocket speed!",
        "aZh": "只有一點點——直到錄音檔用火箭速度開講為止！",
    },
    "a lot": {
        "word": "a lot", "ipa": "/ə lɑːt/", "pos": "adv.", "meaning": "非常、很、許多（修飾動詞或比較級）",
        "secondary": "接名詞時要加 of（a lot of + 可數／不可數名詞）",
        "commonQEn": "Thanks a lot for helping me review the word list!",
        "commonQZh": "「非常」謝謝你幫我複習單字表！",
        "commonAEn": "You're welcome! I also like snacks a lot, hint hint.",
        "commonAZh": "不客氣！我也「非常」喜歡零食喔，暗示得很明顯吧。",
        "qEn": "Does your English feel a lot easier after practicing daily?",
        "qZh": "每天練習之後，英文有沒有覺得簡單很多？",
        "aEn": "Yes, a lot easier—my brain stopped overheating!",
        "aZh": "有，簡單多了——我的大腦終於不再過熱了！",
    },
    "airlines": {
        "word": "airlines", "ipa": "/ˈer.laɪnz/", "pos": "n.", "meaning": "航空公司（常用複數形）",
        "secondary": "常考搭配：book a ticket with an airline（向航空公司訂票）",
        "commonQEn": "Which airlines fly directly from Taipei to Tokyo?",
        "commonQZh": "哪幾家「航空公司」有從台北直飛東京的班機？",
        "commonAEn": "Whichever airlines give out free warm bread and juice!",
        "commonAZh": "只要會發免費熱麵包跟果汁的航空公司我都推！",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "america": {
        "word": "America", "ipa": "/əˈmer.ɪ.kə/", "pos": "n.", "meaning": "美國；美洲",
        "secondary": "常稱 the USA / the United States；形容詞為 American",
        "commonQEn": "My cousin moved to America last summer for college.",
        "commonQZh": "我表哥去年夏天搬去「美國」念大學了。",
        "commonAEn": "Tell him to send back giant pancakes and comic books!",
        "commonAZh": "叫他寄超大鬆餅跟美式漫畫回來！",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "american": {
        "word": "American", "ipa": "/əˈmer.ɪ.kən/", "pos": "adj. / n.", "meaning": "美國的；美國人",
        "secondary": "會考常見：American English（美式英語）、American football（美式足球）",
        "commonQEn": "Do you like watching American movies to practice listening?",
        "commonQZh": "你喜歡看「美國」電影來練習聽力嗎？",
        "commonAEn": "Yes, especially the ones with talking animals and popcorn!",
        "commonAZh": "喜歡啊，特別是有會說話的動物跟爆米花的那種！",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "anybody": {
        "word": "anybody", "ipa": "/ˈen.i.bɑː.di/", "pos": "pron.", "meaning": "任何人（常用於疑問句、否定句；視作單數）",
        "secondary": "肯定句中表「無論誰都行」（Anybody can try.）；同義詞 anyone",
        "commonQEn": "Is anybody sitting in the front row today?",
        "commonQZh": "今天第一排有「任何人」坐嗎？",
        "commonAEn": "Nobody wants to sit near the teacher's chalk dust!",
        "commonAZh": "沒人想坐在老師粉筆灰的搖滾區啦！",
        "qEn": "Can anybody solve this riddle before the bell rings?",
        "qZh": "打鐘前有「任何人」解得出這個謎語嗎？",
        "aEn": "Anybody who stayed awake during class—so not me!",
        "aZh": "任何上課沒打瞌睡的人都可以——所以不是我！",
    },
    "anyone": {
        "word": "anyone", "ipa": "/ˈen.i.wʌn/", "pos": "pron.", "meaning": "任何人（視為單數，後接單數動詞）",
        "secondary": "與形容詞連用時形容詞放後面（anyone special 特別的人）",
        "commonQEn": "Did you tell anyone about our surprise birthday plan?",
        "commonQZh": "你有跟「任何人」說我們的驚喜慶生計畫嗎？",
        "commonAEn": "No, my beak is completely sealed—unless bribed with cake.",
        "commonAZh": "沒有，我的嘴巴緊得很——除非拿蛋糕賄賂我。",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "anything": {
        "word": "anything", "ipa": "/ˈen.i.θɪŋ/", "pos": "pron.", "meaning": "任何事物（常用於疑問句、否定句）",
        "secondary": "修飾語放後面：anything new（任何新鮮事）、anything else（還有別的嗎）",
        "commonQEn": "Do you need anything from the convenience store?",
        "commonQZh": "你需要我從超商幫你買「任何東西」嗎？",
        "commonAEn": "Nothing fancy—just anything sweet, cold, and chocolate!",
        "commonAZh": "不用太講究——只要是甜的、冰的、巧克力的什麼都好！",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "cell phone": {
        "word": "cell phone", "ipa": "/ˈsel foʊn/", "pos": "n.", "meaning": "手機、行動電話（也寫作 cellphone）",
        "secondary": "會考常見搭配：turn off your cell phone（關掉手機）、answer the cell phone",
        "commonQEn": "Remember to turn off your cell phone during the exam.",
        "commonQZh": "考試的時候記得把「手機」關機喔。",
        "commonAEn": "Don't worry, my cell phone is already sleeping in my bag.",
        "commonAZh": "放心，我的手機已經在書包裡乖乖睡覺了。",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "chinese": {
        "word": "Chinese", "ipa": "/tʃaɪˈniːz/", "pos": "n. / adj.", "meaning": "中文、國文；華人的、中式的",
        "secondary": "注意單複數同形（two Chinese）；Chinese New Year（農曆新年）",
        "commonQEn": "What is your favorite Chinese dish at the night market?",
        "commonQZh": "夜市裡你最喜歡的「中式」料理是什麼？",
        "commonAEn": "Beef noodles and dumplings—my tiny tummy is ready!",
        "commonAZh": "牛肉麵跟水餃——我的小肚子已經準備好了！",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "chopsticks": {
        "word": "chopsticks", "ipa": "/ˈtʃɑːp.stɪks/", "pos": "n.", "meaning": "筷子（幾乎總是用複數形）",
        "secondary": "量詞必考：a pair of chopsticks（一雙筷子）",
        "commonQEn": "Could you hand me a pair of chopsticks for the noodles?",
        "commonQZh": "可以遞給我一雙「筷子」吃麵嗎？",
        "commonAEn": "Here you go! Good luck picking up that slippery peanut.",
        "commonAZh": "給你！祝你成功夾起那顆超滑的花生。",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "department store": {
        "word": "department store", "ipa": "/dɪˈpɑːrt.mənt stɔːr/", "pos": "n.", "meaning": "百貨公司",
        "secondary": "會考聽力與閱讀常考地點：food court（美食街）、on sale（特價）",
        "commonQEn": "Let's meet at the main entrance of the department store at two.",
        "commonQZh": "我們兩點在「百貨公司」正門口集合吧。",
        "commonAEn": "Great! I'm heading straight for the basement food court.",
        "commonAZh": "太好了！我要直衝地下美食街！",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "dining room": {
        "word": "dining room", "ipa": "/ˈdaɪ.nɪŋ ruːm/", "pos": "n.", "meaning": "飯廳、餐廳（家裡吃飯的房間）",
        "secondary": "對比 kitchen（廚房）與 living room（客廳）",
        "commonQEn": "Dinner is ready! Come to the dining room right now.",
        "commonQZh": "晚餐好囉！現在快來「飯廳」！",
        "commonAEn": "That is the fastest I have ever moved all week!",
        "commonAZh": "這是我這整個禮拜移動最快的一次！",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "elementary school": {
        "word": "elementary school", "ipa": "/ˌel.əˈmen.tər.i skuːl/", "pos": "n.", "meaning": "國民小學、小學",
        "secondary": "依序升學：elementary school → junior high school → senior high school",
        "commonQEn": "Do you still keep in touch with friends from elementary school?",
        "commonQZh": "你現在還有跟「國小」同學聯絡嗎？",
        "commonAEn": "Yes! We still laugh about our old dodgeball matches.",
        "commonAZh": "有啊！我們現在還會笑以前打躲避球的糗事。",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "everyone": {
        "word": "everyone", "ipa": "/ˈev.ri.wʌn/", "pos": "pron.", "meaning": "每個人、大家（視為單數，接單數動詞）",
        "secondary": "會考文法必考主詞動詞一致：Everyone is here.（不可用 are）",
        "commonQEn": "Everyone in our class is excited about the field trip!",
        "commonQZh": "我們班「每個人」都對校外教學超興奮！",
        "commonAEn": "Especially me—I already packed three bags of chips.",
        "commonAZh": "尤其是我——我已經打包好三包洋芋片了。",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "everything": {
        "word": "everything", "ipa": "/ˈev.ri.θɪŋ/", "pos": "pron.", "meaning": "每一件事、一切事物（視為單數）",
        "secondary": "常用句：Everything is going to be fine.（一切都會沒事的）",
        "commonQEn": "Did you pack everything you need for tomorrow's test?",
        "commonQZh": "明天考試要帶的「所有東西」都裝好了嗎？",
        "commonAEn": "Pencils, eraser, ruler—everything except enough sleep!",
        "commonAZh": "鉛筆、橡皮擦、尺——什麼都帶了，只差足夠的睡眠！",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "goodbye": {
        "word": "goodbye", "ipa": "/ɡʊdˈbaɪ/", "pos": "interj. / n.", "meaning": "再見、告別",
        "secondary": "常考片語：say goodbye to someone（向某人道別）",
        "commonQEn": "Don't forget to say goodbye to Grandpa before we leave.",
        "commonQZh": "我們離開前別忘了跟阿公說「再見」。",
        "commonAEn": "Goodbye, Grandpa! See you next weekend for dumplings!",
        "commonAZh": "阿公再見！下週末再來吃水餃喔！",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "hard-working": {
        "word": "hard-working", "ipa": "/ˌhɑːrdˈwɜːr.kɪŋ/", "pos": "adj.", "meaning": "勤勉的、努力用功的",
        "secondary": "反義詞 lazy（懶惰的）；近義詞 diligent",
        "commonQEn": "Kevin is the most hard-working student in our study group.",
        "commonQZh": "凱文是我們讀書會裡最「用功」的學生。",
        "commonAEn": "And I am the most hard-working sleeper on the sofa!",
        "commonAZh": "而我是沙發上最「勤奮」的午睡選手！",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "he": {
        "word": "he", "ipa": "/hiː/", "pos": "pron.", "meaning": "他（主格，指男性）",
        "secondary": "變化形必背：he（主格）→ his（所有格）→ him（受格）→ his（所有格代名詞）",
        "commonQEn": "Who is that tall boy waving at us? Is he your brother?",
        "commonQZh": "那個對我們揮手的高個子男生是誰？「他」是你哥哥嗎？",
        "commonAEn": "Yes, he is—and he promised to buy us shaved ice!",
        "commonAZh": "對啊，他就是——而且他答應要請我們吃剉冰！",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "her": {
        "word": "her", "ipa": "/hɜːr/", "pos": "pron.", "meaning": "她的（所有格）；她（受格）",
        "secondary": "所有格後必接名詞（her book）；受格放動詞或介系詞後（help her）",
        "commonQEn": "Amy forgot her umbrella, so let's share ours with her.",
        "commonQZh": "艾咪忘了帶「她的」雨傘，我們跟「她」一起撐吧。",
        "commonAEn": "Good idea! Just keep my yellow feathers dry too.",
        "commonAZh": "好主意！記得也要保住我的黃羽毛別淋濕喔。",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "hers": {
        "word": "hers", "ipa": "/hɜːrz/", "pos": "pron.", "meaning": "她的（所有格代名詞＝her＋名詞）",
        "secondary": "不可再接名詞，且沒有撇號（不可寫成 her's）",
        "commonQEn": "Is this blue water bottle yours or hers?",
        "commonQZh": "這個藍色水壺是你的還是「她的」？",
        "commonAEn": "It's hers—mine has three shiny chick stickers on it!",
        "commonAZh": "是「她的」——我的上面貼了三張閃亮小雞貼紙！",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "hi": {
        "word": "hi", "ipa": "/haɪ/", "pos": "interj.", "meaning": "嗨、你好（親切打招呼用語）",
        "secondary": "常考片語：say hi to someone（向某人問好）",
        "commonQEn": "Hi! Long time no see! How was your summer vacation?",
        "commonQZh": "「嗨！」好久不見！你的暑假過得怎麼樣？",
        "commonAEn": "Hi! Too short—I barely finished half my comic pile.",
        "commonAZh": "嗨！太短了——我的漫畫山才看了一半而已。",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "him": {
        "word": "him", "ipa": "/hɪm/", "pos": "pron.", "meaning": "他（受格，放動詞或介系詞後）",
        "secondary": "常見搭配：ask him、wait for him、give it to him",
        "commonQEn": "Have you seen Leo? I need to return this basketball to him.",
        "commonQZh": "你有看到里歐嗎？我要把這顆籃球還給「他」。",
        "commonAEn": "I saw him at the gym practicing free throws!",
        "commonAZh": "我剛在體育館看到「他」正在練罰球！",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "his": {
        "word": "his", "ipa": "/hɪz/", "pos": "pron.", "meaning": "他的（所有格／所有格代名詞同形）",
        "secondary": "既可接名詞（his bike），也可單獨用（The bike is his.）",
        "commonQEn": "Tom left his jacket on the chair—is that cap his too?",
        "commonQZh": "湯姆把「他的」外套留在椅子上——那頂帽子也是「他的」嗎？",
        "commonAEn": "Yes, everything covered in basketball badges is his!",
        "commonAZh": "沒錯，上面別滿籃球徽章的通通都是他的！",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "hot dog": {
        "word": "hot dog", "ipa": "/ˈhɑːt dɔːɡ/", "pos": "n.", "meaning": "熱狗",
        "secondary": "可數名詞（two hot dogs）；常見於棒球賽與超商場景",
        "commonQEn": "I'm starving! Let's grab a hot dog at the baseball game.",
        "commonQZh": "我快餓扁了！看棒球賽時我們去買支「熱狗」吧。",
        "commonAEn": "Put extra ketchup on mine—and don't drop it when they hit a home run!",
        "commonAZh": "幫我多加點番茄醬——而且他們敲全壘打時別把熱狗甩飛了！",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "i": {
        "word": "I", "ipa": "/aɪ/", "pos": "pron.", "meaning": "我（主格，永遠大寫）",
        "secondary": "變化形：I → my → me → mine → myself",
        "commonQEn": "Who wants to volunteer to read the English dialogue aloud?",
        "commonQZh": "誰想自願大聲朗讀這段英文對話？",
        "commonAEn": "I do! As long as I get to play the coolest character!",
        "commonAZh": "「我」要！只要讓我演最帥的角色就行！",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "it": {
        "word": "it", "ipa": "/ɪt/", "pos": "pron.", "meaning": "它、牠（主格／受格）；虛主詞（天氣、時間、距離）",
        "secondary": "會考高頻句型：It takes + 時間 + to V / It is + adj. + to V",
        "commonQEn": "Look outside—it is raining cats and dogs right now!",
        "commonQZh": "看窗外——現在正在下傾盆大雨呢！",
        "commonAEn": "Then it is the perfect weather to stay home and review vocab!",
        "commonAZh": "那「這」就是待在家背單字的完美天氣啦！",
        "qEn": "How long does it take to walk to the MRT station?",
        "qZh": "走到捷運站要花多久時間？",
        "aEn": "It takes ten minutes—or twenty if I stop at the bakery.",
        "aZh": "要花十分鐘——但如果我停下來逛麵包店就要二十分鐘。",
    },
    "its": {
        "word": "its", "ipa": "/ɪts/", "pos": "pron.", "meaning": "它的、牠的（所有格，無撇號）",
        "secondary": "會考超常考陷阱：its（它的）≠ it's（it is / it has 的縮寫）",
        "commonQEn": "The puppy wagged its tail as soon as we opened the door.",
        "commonQZh": "我們一開門，小狗就搖起了「牠的」尾巴。",
        "commonAEn": "Cute! Remember: 'its' has no apostrophe, unlike 'it's'!",
        "commonAZh": "好可愛！記住喔：「its」沒有撇號，跟「it's」不一樣！",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "junior high school": {
        "word": "junior high school", "ipa": "/ˌdʒuː.njər ˈhaɪ skuːl/", "pos": "n.", "meaning": "國民中學、國中",
        "secondary": "國中生為 junior high school student；會考縮寫常見 CAP",
        "commonQEn": "What is the biggest difference between elementary and junior high school?",
        "commonQZh": "國小跟「國中」最大的差別是什麼？",
        "commonAEn": "More English words, heavier backpacks, and cooler school clubs!",
        "commonAZh": "英文單字變多、書包變重，還有更酷的社團活動！",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "living room": {
        "word": "living room", "ipa": "/ˈlɪv.ɪŋ ruːm/", "pos": "n.", "meaning": "客廳、起居室",
        "secondary": "家裡常見空間：living room、bedroom、bathroom、dining room",
        "commonQEn": "Grandma is watching her favorite drama in the living room.",
        "commonQZh": "阿嬤正在「客廳」看她最愛的連續劇。",
        "commonAEn": "Let's walk quietly so we don't block the TV screen!",
        "commonAZh": "我們輕輕走過去，別擋到電視螢幕！",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "mailman": {
        "word": "mailman", "ipa": "/ˈmeɪl.mæn/", "pos": "n.", "meaning": "郵差（複數 mailmen；亦稱 mail carrier）",
        "secondary": "對應地點：post office（郵局）、mailbox（郵筒／信箱）",
        "commonQEn": "Did the mailman deliver my comic magazine yet?",
        "commonQZh": "「郵差」把我的漫畫雜誌送來了嗎？",
        "commonAEn": "Not yet—he only brought three bills and a supermarket flyer.",
        "commonAZh": "還沒——他只送來三張帳單跟一張超市傳單。",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "me": {
        "word": "me", "ipa": "/miː/", "pos": "pron.", "meaning": "我（受格，放動詞或介系詞之後）",
        "secondary": "常用口語：Excuse me.（不好意思）、Follow me.（跟我來）、Me too.（我也是）",
        "commonQEn": "Can you text me the notes from today's science class?",
        "commonQZh": "你可以把今天自然課的筆記傳給「我」嗎？",
        "commonAEn": "Sure! Just remind me after I finish my bowl of soup.",
        "commonAZh": "沒問題！等我喝完這碗湯記得提醒「我」一下。",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "my": {
        "word": "my", "ipa": "/maɪ/", "pos": "pron.", "meaning": "我的（所有格，後面必接名詞）",
        "secondary": "區分 my + 名詞（my bag）與所有格代名詞 mine（It's mine.）",
        "commonQEn": "Have you seen my red eraser? It was right on my desk!",
        "commonQZh": "你有看到「我的」紅色橡皮擦嗎？它剛就在「我的」桌上！",
        "commonAEn": "Check under your elbow—you're leaning right on it!",
        "commonAZh": "看看你手肘底下——你正壓在它上面啦！",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "nice-looking": {
        "word": "nice-looking", "ipa": "/ˌnaɪsˈlʊk.ɪŋ/", "pos": "adj.", "meaning": "好看的、相貌端正的",
        "secondary": "複合形容詞結構：副詞／形容詞 + V-ing（如 good-looking、hard-working）",
        "commonQEn": "Wow, that's a really nice-looking jacket you're wearing!",
        "commonQZh": "哇，你穿的那件外套真的超「好看」耶！",
        "commonAEn": "Thanks! Even a yellow chick needs a sharp look on photo day.",
        "commonAZh": "謝啦！就算是黃色小雞，拍畢業照那天也要帥一下。",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "our": {
        "word": "our", "ipa": "/aʊər/", "pos": "pron.", "meaning": "我們的（所有格，後接名詞）",
        "secondary": "變化形：we → our → us → ours → ourselves",
        "commonQEn": "Our homeroom teacher planned a fun English trivia game.",
        "commonQZh": "「我們的」班導師設計了一個超好玩的英文機智問答。",
        "commonAEn": "Let's team up! Our team is definitely winning first prize.",
        "commonAZh": "我們組隊吧！「我們的」隊伍一定能拿第一名。",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "ours": {
        "word": "ours", "ipa": "/aʊərz/", "pos": "pron.", "meaning": "我們的（所有格代名詞＝our＋名詞）",
        "secondary": "不可再接名詞；常考句型 a friend of ours（我們的一位朋友）",
        "commonQEn": "Their classroom is on the second floor, and ours is on the third.",
        "commonQZh": "他們的教室在二樓，「我們的（教室）」在三樓。",
        "commonAEn": "Climbing those stairs counts as our daily exercise!",
        "commonAZh": "每天爬那些樓梯就當作我們的每日運動吧！",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "post office": {
        "word": "post office", "ipa": "/ˈpoʊst ˌɔː.fɪs/", "pos": "n.", "meaning": "郵局",
        "secondary": "會考問路題常考地標：next to the post office（在郵局旁邊）",
        "commonQEn": "Excuse me, how can I get to the nearest post office?",
        "commonQZh": "不好意思，請問最近的「郵局」怎麼走？",
        "commonAEn": "Go straight two blocks and turn left at the big bakery!",
        "commonAZh": "直走兩個街口，在大麵包店那裡左轉就到了！",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "roc": {
        "word": "R.O.C.", "ipa": "/ˌɑːr.oʊˈsiː/", "pos": "n.", "meaning": "中華民國（Republic of China 的縮寫）",
        "secondary": "常考專有名詞縮寫，書寫時皆大寫",
        "commonQEn": "October 10th is the National Day of the R.O.C.",
        "commonQZh": "十月十日是「中華民國」的國慶日。",
        "commonAEn": "Hurray for fireworks and a day off from school!",
        "commonAZh": "萬歲！有煙火可以看，還放假一天！",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "scooter": {
        "word": "scooter", "ipa": "/ˈskuː.tər/", "pos": "n.", "meaning": "機車、速克達；滑板車",
        "secondary": "會考交通方式必考：ride a scooter / by scooter（騎機車）",
        "commonQEn": "Does your dad go to work by scooter or by MRT?",
        "commonQZh": "你爸爸是騎「機車」還是搭捷運去上班？",
        "commonAEn": "By scooter on sunny days, and by MRT whenever it rains!",
        "commonAZh": "晴天騎機車，下雨天就搭捷運！",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "senior high school": {
        "word": "senior high school", "ipa": "/ˌsiː.njər ˈhaɪ skuːl/", "pos": "n.", "meaning": "高級中學、高中",
        "secondary": "對比 junior high school（國中）；high school 常指高中",
        "commonQEn": "Which senior high school do you hope to enter after the CAP exam?",
        "commonQZh": "會考完之後，你希望能考上哪一間「高中」？",
        "commonAEn": "One with a great library and an awesome cafeteria!",
        "commonAZh": "圖書館很棒、而且合作社超好吃的那一間！",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "she": {
        "word": "she", "ipa": "/ʃiː/", "pos": "pron.", "meaning": "她（主格，指女性）",
        "secondary": "變化形：she → her → her → hers → herself",
        "commonQEn": "Look how fast Mia runs! Is she on the school track team?",
        "commonQZh": "你看米亞跑得多快！「她」是學校田徑隊的嗎？",
        "commonAEn": "Yes, she won two gold medals at the sports day!",
        "commonAZh": "對啊，「她」在運動會拿了兩面金牌！",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "should": {
        "word": "should", "ipa": "/ʃʊd/", "pos": "aux.", "meaning": "應該（助動詞，後接原形動詞）",
        "secondary": "否定為 should not / shouldn't；用來給建議或表達義務",
        "commonQEn": "You look really tired. You should go to bed earlier tonight.",
        "commonQZh": "你看起來好累喔，今晚「應該」早點睡覺。",
        "commonAEn": "You're right—I should stop reading comics under the blanket!",
        "commonAZh": "你說得對——我「應該」停止躲在棉被裡看漫畫了！",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "socks": {
        "word": "socks", "ipa": "/sɑːks/", "pos": "n.", "meaning": "襪子（常用複數形）",
        "secondary": "量詞必考：a pair of socks（一雙襪子）",
        "commonQEn": "Why are you wearing two different colored socks today?",
        "commonQZh": "你今天怎麼穿兩隻不同顏色的「襪子」？",
        "commonAEn": "Because the washing machine ate the matching ones!",
        "commonAZh": "因為洗衣機把成對的那隻吃掉了啦！",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "soy sauce": {
        "word": "soy sauce", "ipa": "/ˈsɔɪ sɔːs/", "pos": "n.", "meaning": "醬油（不可數名詞）",
        "secondary": "量詞：a bottle of soy sauce（一瓶醬油）",
        "commonQEn": "Could you pass the soy sauce? These dumplings need a little dip.",
        "commonQZh": "可以遞一下「醬油」嗎？這些水餃需要沾一點。",
        "commonAEn": "Careful—don't spill soy sauce on your white school shirt!",
        "commonAZh": "小心喔——別把醬油滴到你白色的制服襯衫上了！",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "sports": {
        "word": "sports", "ipa": "/spɔːrts/", "pos": "n.", "meaning": "運動、體育（常作複數或複合名詞修飾語）",
        "secondary": "常見搭配：play sports（做運動）、sports day（運動會）、sports shoes（運動鞋）",
        "commonQEn": "What sports do you usually play after school?",
        "commonQZh": "放學後你平常都做什麼「運動」？",
        "commonAEn": "Badminton on Mondays, and chasing the school bus on Fridays!",
        "commonAZh": "星期一打羽球，星期五則是在校門口追校車！",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "taiwan": {
        "word": "Taiwan", "ipa": "/ˌtaɪˈwɑːn/", "pos": "n.", "meaning": "台灣",
        "secondary": "形容詞／國民：Taiwanese（台灣的／台灣人）",
        "commonQEn": "What do you want to show your pen pal when she visits Taiwan?",
        "commonQZh": "你筆友來「台灣」玩的時候，你想帶她去看什麼？",
        "commonAEn": "Night markets, Taroko mountains, and real bubble milk tea!",
        "commonAZh": "夜市、太魯閣山景，還有正宗珍珠奶茶！",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "their": {
        "word": "their", "ipa": "/ðer/", "pos": "pron.", "meaning": "他們的、牠們的（所有格，後接名詞）",
        "secondary": "易混淆同音字：their（他們的）vs. there（那裡）vs. they're（they are）",
        "commonQEn": "The students finished their science project ahead of time.",
        "commonQZh": "學生們提早完成了「他們的」科展專題。",
        "commonAEn": "Nice! Let's hope their volcano model doesn't erupt in class!",
        "commonAZh": "太讚了！只希望他們的火山模型別在教室噴發！",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "theirs": {
        "word": "theirs", "ipa": "/ðerz/", "pos": "pron.", "meaning": "他們的（所有格代名詞＝their＋名詞）",
        "secondary": "不可再接名詞，且不加撇號",
        "commonQEn": "Our poster looks colorful, and theirs looks super neat!",
        "commonQZh": "我們的海報色彩繽紛，「他們的（海報）」看起來超整齊！",
        "commonAEn": "Both posters deserve an A-plus and a giant sticker!",
        "commonAZh": "兩張海報都值得拿 A+ 再送一張超大貼紙！",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "them": {
        "word": "them", "ipa": "/ðem/", "pos": "pron.", "meaning": "他們、牠們、它們（受格）",
        "secondary": "放於動詞或介系詞後：invite them、all of them、most of them",
        "commonQEn": "Those new vocabulary cards are great—where did you buy them?",
        "commonQZh": "那些新的單字卡好棒喔——你在哪裡買到「它們」的？",
        "commonAEn": "I didn't buy them; I made them right here with you!",
        "commonAZh": "我沒買啦，是我就在這裡跟你一起做的！",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "they": {
        "word": "they", "ipa": "/ðeɪ/", "pos": "pron.", "meaning": "他們、她們、牠們、它們（複數主格）",
        "secondary": "動詞搭配複數形（they are / they have / they do）",
        "commonQEn": "Where are Ben and Lucy? They promised to meet us at the library.",
        "commonQZh": "阿班跟露西去哪了？「他們」答應在圖書館碰面的。",
        "commonAEn": "Relax, they are just buying iced tea across the street.",
        "commonAZh": "放輕鬆，「他們」只是在對街買冰紅茶而已。",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "us": {
        "word": "us", "ipa": "/ʌs/", "pos": "pron.", "meaning": "我們（受格）",
        "secondary": "Let's = Let us（讓我們…吧）；join us（加入我們）",
        "commonQEn": "Our English teacher told us a hilarious story about London.",
        "commonQZh": "英文老師跟「我們」講了一個關於倫敦的超好笑故事。",
        "commonAEn": "No wonder all of us stayed awake for the whole period!",
        "commonAZh": "難怪「我們」全班一整節課都精神飽滿！",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "valentine": {
        "word": "valentine", "ipa": "/ˈvæl.ən.taɪn/", "pos": "n.", "meaning": "情人節賀卡／禮物；情人（Valentine's Day 情人節）",
        "secondary": "2 月 14 日為 Valentine's Day（西洋情人節）",
        "commonQEn": "Are you making a Valentine's Day card for your best friend?",
        "commonQZh": "你在幫最好的朋友做「情人節」卡片嗎？",
        "commonAEn": "Yes—and I'm drawing a giant heart shaped like a fried egg!",
        "commonAZh": "對啊——我還要在上面畫一顆荷包蛋形狀的大愛心！",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "we": {
        "word": "we", "ipa": "/wiː/", "pos": "pron.", "meaning": "我們（主格）",
        "secondary": "變化形：we → our → us → ours → ourselves",
        "commonQEn": "Should we review thirty words today before playing games?",
        "commonQZh": "打電動之前，「我們」今天要不要先複習三十個單字？",
        "commonAEn": "Deal! If we finish fast, we earn extra comic reading time!",
        "commonAZh": "成交！如果「我們」很快背完，就多賺一點看漫畫時間！",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "who": {
        "word": "who", "ipa": "/huː/", "pos": "pron.", "meaning": "誰（疑問詞）；關係代名詞（先行詞為人）",
        "secondary": "會考關代必考：The girl who is wearing glasses is my sister.",
        "commonQEn": "Who left this cute yellow keychain on the teacher's desk?",
        "commonQZh": "是「誰」把這個可愛的黃色鑰匙圈留在講桌上的？",
        "commonAEn": "Maybe the classmate who always borrows your highlighter!",
        "commonAZh": "說不定是那個總是跟你借螢光筆的同學喔！",
        "qEn": "Do you know the student who won the English speech contest?",
        "qZh": "你認識那個贏得英文演講比賽的學生嗎？",
        "aEn": "Yes! She's the one who practices aloud on the way to school.",
        "aZh": "認識！她就是那個每天上學路上都大聲練習的人。",
    },
    "whose": {
        "word": "whose", "ipa": "/huːz/", "pos": "pron.", "meaning": "誰的（疑問詞／所有格關係代名詞）",
        "secondary": "易混淆同音字：whose（誰的）≠ who's（who is / who has）",
        "commonQEn": "Whose umbrella is this? Someone forgot it by the door.",
        "commonQZh": "這把傘是「誰的」？有人忘在門邊了。",
        "commonAEn": "Not mine—mine has tiny chick footprints all over it!",
        "commonAZh": "不是我的——我的傘面上印滿小雞腳印！",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "wok": {
        "word": "wok", "ipa": "/wɑːk/", "pos": "n.", "meaning": "炒菜鍋、中華大炒鍋",
        "secondary": "台灣飲食文化常考字（搭配 stir-fry 快炒、soy sauce 醬油）",
        "commonQEn": "Dad is stir-frying vegetables in a big wok right now.",
        "commonQZh": "爸爸現在正用大「炒鍋」快炒青菜呢。",
        "commonAEn": "Ooh, I can smell the garlic from all the way upstairs!",
        "commonAZh": "喔喔，我在樓上就聞到超香的蒜頭味了！",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "you": {
        "word": "you", "ipa": "/juː/", "pos": "pron.", "meaning": "你、你們（主格與受格同形）",
        "secondary": "不管指「你」或「你們」，be 動詞一律配 are / were",
        "commonQEn": "Are you ready for the big English quiz this Friday?",
        "commonQZh": "「你」準備好迎接這週五的英文大考了嗎？",
        "commonAEn": "With you quizzing me every night, I'm totally ready!",
        "commonAZh": "有「你」每天晚上幫我抽考，我完全準備好了！",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "your": {
        "word": "your", "ipa": "/jʊr/", "pos": "pron.", "meaning": "你的、你們的（所有格，後接名詞）",
        "secondary": "易混淆同音字：your（你的）≠ you're（you are）",
        "commonQEn": "Don't forget to write your name at the top of the test sheet.",
        "commonQZh": "別忘了在考卷最上方寫上「你的」名字。",
        "commonAEn": "Thanks for reminding me—that would be a tragic zero!",
        "commonAZh": "謝啦提醒我——沒寫名字拿零分也太悲劇了！",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "yours": {
        "word": "yours", "ipa": "/jʊrz/", "pos": "pron.", "meaning": "你的、你們的（所有格代名詞＝your＋名詞）",
        "secondary": "不可再接名詞，且沒有撇號；書信結尾常見 Sincerely yours",
        "commonQEn": "My pencil case is green. Which one is yours?",
        "commonQZh": "我的鉛筆盒是綠色的。哪一個才是「你的」？",
        "commonAEn": "The bright yellow one with sunglasses drawn on it is mine—not yours!",
        "commonAZh": "那個亮黃色、上面畫墨鏡的是我的——不是「你的」喔！",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
    "yourselves": {
        "word": "yourselves", "ipa": "/jʊrˈselvz/", "pos": "pron.", "meaning": "你們自己（複數反身代名詞）",
        "secondary": "常考片語：enjoy yourselves（玩得開心）、help yourselves to...（請自行享用）",
        "commonQEn": "Welcome, everyone! Please help yourselves to the fruit and juice.",
        "commonQZh": "歡迎大家！水果跟果汁請「你們自己」隨意取用喔。",
        "commonAEn": "Did she say help ourselves? Save some watermelon for me!",
        "commonAZh": "她剛剛說隨意取用對吧？幫我留幾塊西瓜！",
        "qEn": "", "qZh": "", "aEn": "", "aZh": "",
    },
}

# 12 大生活與學科主題定義（順序即介面呈現順序）
TOPICS = [
    {"id": "people",   "name": "人物與身體", "icon": "👤", "desc": "家人稱謂、職業角色、身體部位與人稱代名詞"},
    {"id": "feelings", "name": "情緒與性格", "icon": "😊", "desc": "內心感受、個性特質、外貌與評價形容詞"},
    {"id": "home",     "name": "居家與日常", "icon": "🏠", "desc": "居家空間、家具擺設、衣物穿搭與生活用品"},
    {"id": "food",     "name": "飲食與烹飪", "icon": "🍜", "desc": "食物蔬果、飲料甜點、餐廳點餐、味道與廚具"},
    {"id": "school",   "name": "校園與學習", "icon": "🏫", "desc": "學校科目、文具課本、考試語言與讀書活動"},
    {"id": "travel",   "name": "交通與旅遊", "icon": "🚌", "desc": "交通工具、地點建築、問路方向、國家與觀光"},
    {"id": "nature",   "name": "自然與動物", "icon": "🌳", "desc": "動物昆蟲、花草樹木、天氣季節與地理環境"},
    {"id": "time",     "name": "時間與數量", "icon": "⏰", "desc": "時間日期、星期月份、數字順序、頻率與單位"},
    {"id": "leisure",  "name": "運動與休閒", "icon": "🏃", "desc": "球類運動、音樂藝術、影音遊戲、節慶與派對"},
    {"id": "work",     "name": "購物與科技", "icon": "🛍️", "desc": "金錢買賣、職場商業、電腦網路、手機與媒體"},
    {"id": "health",   "name": "健康與社會", "icon": "🩺", "desc": "身體健康、看病醫療、安全法律、社會與文化"},
    {"id": "actions",  "name": "核心動作與句構", "icon": "⚡", "desc": "高頻動作變化、思考溝通、介系詞、連接詞與片語"},
]

# 精準英文詞彙→主題直接對照表（針對高頻易模糊詞先精確歸類）
EXACT_TOPIC_WORDS: dict[str, str] = {}

_SEED_GROUPS = {
    "people": """
        i me my mine myself you your yours yourself yourselves he him his himself
        she her hers herself it its itself we us our ours ourselves they them their theirs themselves
        who whom whose anybody anyone everybody everyone nobody somebody someone
        man men woman women boy girl child children kid baby teen teenager adult youth
        person people human guy buddy pal friend classmate roommate neighbor guest host
        stranger visitor foreigner customer passenger audience crowd public
        family parent parents father dad daddy mother mom mommy brother sister twin
        son daughter husband wife couple uncle aunt cousin nephew niece
        grandfather grandpa grandmother grandma grandparent grandson granddaughter relative
        king queen prince princess hero giant angel god ghost monster alien
        teacher student pupil principal boss leader captain coach member player
        doctor nurse dentist vet patient lawyer judge police policeman officer soldier
        pilot driver mailman postman farmer fisherman worker engineer scientist artist
        singer actor actress dancer writer author painter musician chef cook baker waiter waitress
        clerk secretary manager president mayor clerk reporter journalist barber guard
        body head face hair eye eyebrow ear nose mouth lip tooth teeth tongue chin cheek neck
        throat shoulder arm elbow wrist hand finger thumb nail palm chest breast stomach belly
        waist back hip leg knee ankle foot feet toe skin bone blood heart brain lung muscle
        beard mustache wing tail feather paw claw horn fur
        sir madam mr mrs ms miss name nickname age gender male female boyfriend girlfriend
    """,
    "food": """
        food meal breakfast lunch dinner supper snack dessert picnic buffet barbecue
        rice noodle noodles bread toast bun sandwich burger hamburger hot dog pizza pasta spaghetti
        steak beef pork chicken duck turkey ham bacon sausage egg omelet tofu
        fish seafood shrimp crab lobster salmon tuna sushi dumpling dumplings soup stew salad
        cheese butter cream yogurt milk milkshake ice cream cake pie cookie biscuit cracker
        candy sweet chocolate gum popcorn chip chips fries french fries pancake waffle donut
        jam honey sugar salt pepper oil vinegar soy sauce ketchup sauce spice curry
        fruit apple banana orange lemon lime grape peach pear plum cherry berry strawberry
        watermelon melon mango papaya guava pineapple kiwi coconut nut peanut walnut bean pea
        vegetable veggie carrot potato tomato onion garlic ginger cabbage lettuce spinach
        corn cucumber pumpkin broccoli mushroom pepper chili
        drink beverage water tea coffee juice soda cola coke beer wine alcohol
        eat ate eaten drink drank drunk chew bite swallow taste smell cook bake boil fry roast grill
        chop slice peel mix stir pour serve order tip menu recipe ingredient dish plate bowl
        cup mug glass fork knife spoon chopsticks straw napkin pot pan wok oven fridge freezer
        hungry thirsty full yummy delicious tasty fresh sweet sour bitter salty spicy hot crispy juicy
        raw ripe rotten diet fat calorie vegetarian
    """,
    "home": """
        home house apartment flat building roof wall floor ceiling door gate window stairs step
        room bedroom living room dining room kitchen bathroom restroom toilet shower tub
        balcony yard garden garage basement attic hall hallway entrance exit fence gate
        furniture table desk chair seat bench sofa couch bed pillow blanket sheet quilt mattress
        cabinet drawer shelf closet wardrobe cupboard mirror lamp light bulb candle fan
        air conditioner heater carpet rug curtain mat clock alarm clock key lock bell
        broom mop vacuum bucket trash garbage rubbish waste basket bin towel soap shampoo
        toothbrush toothpaste comb brush tissue paper umbrella raincoat
        clothes clothing shirt t-shirt blouse sweater jacket coat vest suit tie dress skirt
        pants trousers jeans shorts underwear socks shoe shoes boot boots slipper sneaker heel
        hat cap scarf glove gloves belt pocket button zipper sleeve collar
        glasses sunglasses watch ring necklace bracelet earring jewelry bag purse wallet backpack
        suitcase luggage box case jar bottle can tin pot
        wear wore worn dress undress wash dry iron fold sweep mop clean tidy scrub wipe
        live stay sleep wake nap rest dream snore yawn bathe shower brush shave
    """,
    "school": """
        school kindergarten elementary school junior high school senior high school high school
        college university campus classroom lab laboratory library gym playground cafeteria
        office auditorium hall blackboard whiteboard chalk eraser desk locker uniform
        student classmate teacher professor tutor principal coach
        class course lesson subject major grade level semester term recess break
        english chinese math mathematics science physics chemistry biology history geography
        art music pe physical education computer civics literature grammar
        book textbook notebook workbook dictionary magazine newspaper novel story poem essay
        article page chapter title paragraph sentence phrase word vocabulary letter alphabet
        pronunciation accent meaning definition example question answer riddle
        pen pencil marker crayon ruler scissors glue tape stapler clip folder binder
        chalkboard map globe calculator backpack schoolbag
        study learn teach educate train practice review preview memorize remember forget recite
        read write spell draw paint count calculate solve check correct grade mark score
        test exam quiz homework assignment report project speech presentation
        pass fail graduate attend absent present tardy late cheat copy
        knowledge wisdom skill ability talent intelligence mistake error fact truth reason idea
        noun verb adjective adverb pronoun preposition conjunction auxiliary
    """,
    "travel": """
        car bus taxi cab truck van jeep train subway mrt metro tram streetcar railway
        plane airplane aircraft jet helicopter rocket spaceship ship boat ferry yacht sail
        bicycle bike motorcycle scooter skateboard sled wagon cart ambulance fire engine
        wheel tire engine gas fuel oil seat belt helmet ticket fare pass passport visa
        trip travel journey tour voyage flight cruise ride drive sail fly land take off
        airport station stop bus stop harbor port dock bridge tunnel highway freeway road street
        avenue lane alley corner sidewalk crosswalk path trail track route way map guide
        traffic jam light sign signal speed limit accident crash parking lot
        place area spot site location address region zone district neighborhood
        city town village country nation capital state province island coast border
        taiwan roc america american japan japanese korea korean china chinese britain british
        england english france french germany german canada canadian australia australian
        asia asian europe european africa african india indian spain spanish italy italian
        hotel motel inn hostel resort camp camping tent cabin
        park zoo museum theater cinema bank post office hospital clinic church temple
        castle palace tower statue monument square plaza market supermarket store shop mall
        department store restaurant cafe bakery bookstore pharmacy drugstore bar pub
        factory farm ranch warehouse prison jail court
        north south east west left right front back behind beside between near far close away
        inside outside upstairs downstairs abroad overseas local foreign downtown
        go went gone come came arrive reach leave depart enter exit return visit explore
        walk run jog hike climb cross turn follow lead guide pack unpack board
    """,
    "nature": """
        nature world earth globe universe space sky heaven sun moon star planet galaxy
        air wind breeze storm typhoon hurricane tornado thunder lightning rain rainbow shower
        snow frost ice hail fog mist cloud shade shadow sunshine sunlight heat warmth
        weather climate season spring summer autumn fall winter temperature degree
        water sea ocean wave tide river stream creek brook lake pond pool waterfall spring
        mountain hill peak valley cliff cave rock stone sand mud soil dirt clay dust ground land
        forest woods jungle bush grass lawn field meadow desert beach shore coast island
        fire flame smoke ash volcano earthquake flood drought
        plant tree leaf leaves branch root trunk stem bark seed flower blossom rose lily lotus
        tulip grass weed bamboo wood timber log fruit berry nut
        animal pet wildlife creature beast insect bug bird fish mammal reptile
        dog puppy cat kitten mouse rat hamster rabbit bunny pig cow bull ox calf sheep lamb goat
        horse pony donkey chicken hen rooster chick duck goose turkey bird eagle owl crow
        pigeon parrot swan penguin peacock bat
        lion tiger bear panda elephant giraffe zebra monkey ape gorilla kangaroo koala deer fox
        wolf hippo rhino camel whale dolphin shark seal octopus crab turtle tortoise frog toad
        snake lizard dinosaur dragon bee wasp ant butterfly moth spider fly mosquito cockroach
        worm snail
        grow bloom fade wither plant water dig harvest hunt bark meow roar chirp fly swim crawl
        environment pollution recycle garbage energy solar green wild natural organic
    """,
    "time": """
        time moment second minute hour day night morning noon afternoon evening midnight
        dawn sunrise sunset dusk today tonight tomorrow yesterday weekday weekend holiday vacation
        week month year decade century era age past present future
        monday tuesday wednesday thursday friday saturday sunday
        january february march april may june july august september october november december
        date calendar schedule deadline period term season
        now then soon later early late already yet still ago before after during while until till
        since always usually often frequently sometimes occasionally seldom rarely never ever
        once twice daily weekly monthly yearly annual
        first second third fourth fifth sixth seventh eighth ninth tenth last final next previous
        zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen
        fifteen sixteen seventeen eighteen nineteen twenty thirty forty fifty sixty seventy eighty
        ninety hundred thousand million billion
        half quarter double triple single pair couple dozen score
        number amount quantity total sum average percent percentage rate ratio
        size length width height depth weight distance speed degree
        inch foot yard mile meter centimeter millimeter kilometer gram kilogram pound ounce liter
        gallon ton
        many much few little a few a little several some any all both each every enough plenty
        more most less least extra whole entire part piece bit slice drop bunch crowd group
    """,
    "leisure": """
        sport sports game match race contest competition tournament olympics team player coach fan
        ball basketball baseball football soccer volleyball tennis badminton ping-pong table tennis
        golf bowling hockey rugby cricket boxing wrestling karate judo
        swim swimming dive surf ski skate skating jog jogging run running race track bike cycling
        climb hiking camp camping fish fishing yoga exercise workout gym
        score point goal win won lose lost tie beat defeat cheer clap prize medal trophy champion
        music song melody rhythm tune beat band concert choir opera
        piano guitar violin drum flute trumpet horn whistle sing sang sung hum dance ballet
        movie film cinema theater drama play stage act actor actress comedy cartoon comic
        animation video tv television channel program show news radio podcast
        art painting drawing picture photo photograph camera selfie sculpture craft origami
        book novel story fairy tale magic trick puzzle chess card cards dice toy doll robot kite
        balloon fireworks
        party festival holiday birthday wedding christmas halloween thanksgiving easter valentine
        new year parade carnival celebration gift present card wish surprise
        fun joy hobby interest leisure play relax enjoy entertain laugh smile joke humor
        vacation picnic barbecue outing date
    """,
    "work": """
        money cash coin bill dollar cent yen euro yuan check credit card wallet purse
        bank account save spend waste cost pay paid price fee fare rent tax tip bill receipt
        budget wealth fortune profit loss debt loan
        buy bought sell sold shop shopping store market supermarket mall department store
        brand product goods item bargain sale discount deal order deliver delivery package
        customer buyer seller clerk cashier owner boss manager company firm business factory
        office industry trade export import market economy
        job work career profession occupation duty task labor hire employ fire quit retire
        salary wage pay income bonus interview resume
        computer laptop desktop tablet screen monitor keyboard mouse printer scanner
        phone telephone cell phone smartphone app software program system data file folder
        internet web website online wifi network email mail letter message text chat blog
        post video photo camera battery charger power cable plug switch button machine robot
        engine tool device gadget technology digital electronic smart ai
        media news newspaper magazine radio tv press ad advertisement commercial sign poster
        call dial ring answer hang up type click tap scroll search download upload send receive
        print copy paste save delete share post comment like
    """,
    "health": """
        health healthy fit strong weak sick ill unwell disease illness sickness fever cold flu
        cough sneeze headache toothache stomachache backache sore throat pain ache hurt wound
        injury bruise burn cut bleed blood scar allergy cancer virus germ bacteria aids
        hospital clinic emergency ambulance doctor nurse dentist surgeon patient
        medicine drug pill tablet capsule vitamin vaccine shot injection bandage plaster cast
        checkup examine treat cure heal recover rest exercise diet nutrition
        life live alive dead die death birth born breathe breath heartbeat pulse
        safe safety danger dangerous risk hazard rescue save protect guard defend warn alarm
        police crime thief robber steal rob murder kill attack fight battle war peace army weapon
        gun knife bomb prison jail arrest
        law rule regulation right freedom justice court judge lawyer fair unfair equal
        government nation country state society community citizen public politics election vote
        president mayor king queen war peace flag anthem culture tradition custom religion
        charity donate volunteer help aid support welfare poverty homeless
    """,
    "feelings": """
        happy glad joyful cheerful delighted pleased excited thrilled proud satisfied content
        sad unhappy sorrowful depressed lonely gloomy upset disappointed heartbroken
        angry mad furious annoyed irritated upset jealous envious bitter
        afraid scared frightened terrified nervous anxious worried tense shy embarrassed ashamed
        guilty regretful sorry
        surprised amazed shocked astonished confused puzzled curious interested bored tired
        sleepy exhausted weary lazy
        love like adore fond care hate dislike detest fear hope wish trust doubt respect admire
        envy pity forgive blame praise thank apologize complain cry weep sob laugh giggle smile
        grin frown sigh scream shout yell cheer
        kind nice friendly gentle warm sweet polite humble honest sincere loyal brave courageous
        bold confident smart clever wise bright brilliant intelligent genius creative talented
        funny humorous witty silly foolish stupid dumb crazy wild mad
        good great wonderful excellent awesome fantastic terrific marvelous super fine okay
        nice lovely pretty beautiful handsome cute charming gorgeous attractive nice-looking
        ugly plain strange weird odd unusual rare normal common ordinary typical
        bad terrible awful horrible dreadful poor evil cruel wicked mean rude selfish greedy
        strict tough serious calm quiet peaceful patient polite
        hard-working diligent careful careless neat tidy messy dirty clean
        rich wealthy poor famous popular well-known successful lucky unlucky fortunate
        important necessary essential useful helpful valuable precious special main major
        simple easy difficult hard complex tough possible impossible certain sure clear obvious
        true false real fake right wrong correct exact
    """,
}

for _tid, _words_str in _SEED_GROUPS.items():
    for _tok in re.split(r"\s+", _words_str.strip()):
        if _tok:
            EXACT_TOPIC_WORDS[_tok.lower()] = _tid
    # also capture multi-word phrases explicitly
for _phrase, _tid in [
    ("hot dog", "food"), ("ice cream", "food"), ("french fries", "food"), ("soy sauce", "food"),
    ("living room", "home"), ("dining room", "home"), ("air conditioner", "home"), ("alarm clock", "home"),
    ("elementary school", "school"), ("junior high school", "school"), ("senior high school", "school"),
    ("high school", "school"), ("physical education", "school"),
    ("bus stop", "travel"), ("department store", "work"), ("post office", "travel"),
    ("fire engine", "travel"), ("parking lot", "travel"), ("seat belt", "travel"),
    ("bicycle riding", "leisure"), ("table tennis", "leisure"), ("fairy tale", "leisure"),
    ("new year", "leisure"), ("credit card", "work"), ("cell phone", "work"),
    ("sore throat", "health"), ("a few", "time"), ("a little", "time"), ("a lot", "time"),
    ("a lot of", "time"),    ("nice-looking", "feelings"), ("hard-working", "feelings"),
    ("good-looking", "feelings"), ("well-known", "feelings"),
    ("a", "actions"), ("an", "actions"), ("the", "actions"),
    ("am", "actions"), ("is", "actions"), ("are", "actions"), ("be", "actions"),
    ("was", "actions"), ("were", "actions"), ("been", "actions"),
    ("do", "actions"), ("does", "actions"), ("did", "actions"),
    ("have", "actions"), ("has", "actions"), ("had", "actions"),
    ("can", "actions"), ("could", "actions"), ("will", "actions"), ("would", "actions"),
    ("shall", "actions"), ("should", "actions"), ("may", "actions"), ("might", "actions"), ("must", "actions"),
    ("across", "travel"), ("along", "travel"), ("toward", "travel"), ("towards", "travel"),
    ("through", "travel"), ("around", "travel"), ("beyond", "travel"),
    ("argue", "feelings"), ("believe", "feelings"), ("belief", "feelings"), ("behave", "feelings"),
    ("addition", "time"), ("answer", "school"), ("apply", "work"),
    ("about", "actions"), ("above", "actions"), ("against", "actions"), ("among", "actions"),
    ("although", "actions"), ("though", "actions"), ("because", "actions"), ("however", "actions"),
    ("therefore", "actions"), ("unless", "actions"), ("whether", "actions"), ("and", "actions"),
    ("but", "actions"), ("or", "actions"), ("so", "actions"), ("if", "actions"), ("that", "actions"),
    ("this", "actions"), ("these", "actions"), ("those", "actions"), ("what", "actions"),
    ("which", "actions"), ("where", "travel"), ("when", "time"), ("why", "actions"), ("how", "actions"),
]:
    EXACT_TOPIC_WORDS[_phrase] = _tid

# 中文關鍵字次序歸類規則（避免單字誤配，如「信」誤配「相信」、「人」誤配動詞）
ZH_TOPIC_RULES: list[tuple[str, str]] = [
    ("food", r"食物|吃飯|喝水|早餐|午餐|晚餐|點心|零食|飯|麵條|牛肉|豬肉|雞肉|蔬菜|水果|湯|茶|咖啡|牛奶|砂糖|食鹽|醬油|餅乾|蛋糕|麵包|廚房|烹調|煮|炒|烤|煎|炸|甜味|酸味|苦味|辣味|鹹味|飢餓|口渴|碗|盤子|筷子|杯子|酒|飲料|海鮮|豆腐|沙拉"),
    ("school", r"學校|學生|老師|教授|教室|課程|課本|文具|鉛筆|原子筆|考試|測驗|作業|題目|單字|詞彙|句子|語言|數學|科學|歷史|地理|圖書館|學習|教學|閱讀|背誦|畢業|學期|成績|分數|字典|文法|名詞|動詞|形容詞|副詞|助動詞|校園"),
    ("travel", r"汽車|公車|計程車|卡車|火車|捷運|飛機|航空|船隻|腳踏車|機車|街道|馬路|橋樑|車站|機場|港口|旅行|旅遊|觀光|飯店|旅館|地圖|方向|東方|西方|南方|北方|城市|城鎮|鄉村|島嶼|公園|博物館|郵局|廣場|教堂|寺廟|出發|抵達|搭乘|交通|駕駛|問路"),
    ("nature", r"動物|鳥類|貓|狗|馬|牛|羊|豬|雞|鴨|魚類|昆蟲|蜜蜂|蝴蝶|蛇|青蛙|熊|獅子|老虎|大象|猴子|兔子|老鼠|狐狸|鯨魚|鯊魚|烏龜|植物|樹木|花朵|草地|樹葉|森林|山脈|河流|湖泊|海洋|瀑布|石頭|沙灘|天空|太陽|月亮|星星|雲朵|下雨|下雪|暴風|雷電|濃霧|季節|春天|夏天|秋天|冬天|天氣|氣候|地震|火山|環境|自然|環保|污染|回收"),
    ("health", r"健康|生病|疾病|頭痛|牙痛|胃痛|發燒|感冒|咳嗽|醫院|診所|醫生|護士|藥物|治療|受傷|流血|呼吸|急救|安全|危險|警察|犯罪|小偷|搶劫|法律|規定|政府|總統|國家|社會|市民|選舉|投票|戰爭|和平|軍隊|武器|權利|自由|正義|文化|傳統|宗教|慈善|救援|保護"),
    ("home", r"房子|房屋|公寓|房間|客廳|臥室|飯廳|浴室|廁所|陽台|花園|屋頂|牆壁|地板|天花板|樓梯|大門|窗戶|桌子|椅子|沙發|床鋪|枕頭|棉被|衣櫃|書架|鏡子|檯燈|鬧鐘|鑰匙|門鎖|掃地|打掃|洗衣|衣服|襯衫|褲子|裙子|鞋子|襪子|帽子|外套|毛衣|圍巾|手套|背包|雨傘|眼鏡|手錶|首飾|家具|垃圾|睡覺|洗澡"),
    ("leisure", r"運動|球類|籃球|棒球|足球|網球|羽球|比賽|隊伍|獎牌|冠軍|音樂|歌曲|唱歌|跳舞|鋼琴|吉他|小提琴|電影|戲劇|舞台|演員|繪畫|藝術|照片|相機|電視|節目|玩具|遊戲|下棋|撲克牌|派對|節日|慶祝|禮物|生日|婚禮|娛樂|休閒|興趣|嗜好|度假|露營|烤肉|喜劇|漫畫"),
    ("work", r"金錢|硬幣|鈔票|美元|銀行|帳戶|存款|花費|價格|費用|稅金|薪水|工資|公司|企業|商業|工廠|辦公室|工作|職業|雇用|辭職|退休|購買|販賣|商店|市場|超市|百貨|折扣|特價|電腦|網路|手機|電話|簡訊|電子郵件|信件|郵寄|軟體|程式|資料|網站|媒體|新聞|報紙|廣告|科技|機器|工具|設備"),
    ("time", r"時間|幾秒|分鐘|小時|昨天|今天|明天|早上|中午|下午|晚上|午夜|週末|假日|假期|星期|月份|年度|世紀|時代|現在|過去|未來|總是|通常|經常|偶爾|很少|從不|曾經|已經|剛剛|馬上|很快|提早|遲到|第一|第二|數字|一百|一千|百萬|一半|雙倍|公分|公尺|公里|公克|公斤|數量|總數|比例|速度|長度|寬度|高度|重量|距離"),
    ("people", r"家庭|家人|父母|爸爸|媽媽|父親|母親|哥哥|弟弟|姊姊|妹妹|叔叔|阿姨|爺爺|奶奶|祖父|祖母|丈夫|妻子|兒子|女兒|親戚|朋友|同學|鄰居|客人|主人|老師|醫生|律師|警官|士兵|農夫|工程師|科學家|藝術家|歌手|作家|廚師|服務生|店員|秘書|經理|身體|頭部|臉部|眼睛|耳朵|鼻子|嘴巴|牙齒|舌頭|頭髮|肩膀|手臂|手指|胸部|肚子|背部|大腿|膝蓋|皮膚|骨頭|血液|心臟|大腦|人類|男孩|女孩|小孩|嬰兒|青少年|成人"),
    ("feelings", r"快樂|開心|高興|喜歡|喜愛|討厭|生氣|憤怒|悲傷|傷心|難過|寂寞|害怕|恐懼|緊張|擔心|害羞|尷尬|驕傲|滿意|失望|驚訝|困惑|好奇|無聊|疲倦|累|懶惰|親切|友善|溫柔|禮貌|誠實|勇敢|自信|聰明|愚蠢|有趣|幽默|美麗|漂亮|英俊|可愛|醜陋|奇怪|普通|糟糕|可怕|嚴格|冷靜|安靜|耐心|勤勉|努力|仔細|粗心|乾淨|骯髒|富有|貧窮|有名|成功|幸運|重要|必要|有用|特別|簡單|容易|困難|可能|確定|清楚|相信|信仰|誠懇|熱情|感激|道歉|原諒|抱怨|稱讚"),
]


def gh_fetch_raw(repo: str, path: str) -> str:
    out = subprocess.check_output(
        ["gh", "api", f"repos/{repo}/contents/{path}", "--jq", ".content"]
    ).decode("utf-8")
    return base64.b64decode(out).decode("utf-8", errors="replace")


def parse_rootmemo(text: str) -> dict[str, tuple[str, str]]:
    """解析 greenhill33/rootmemo 的 word=[詞性]解釋 格式"""
    result: dict[str, tuple[str, str]] = {}
    for line in text.splitlines():
        line = line.strip()
        if not line or "=" not in line:
            continue
        w, m = line.split("=", 1)
        w = w.strip()
        if w:
            result[w.lower()] = (w, m.strip())
    return result


def clean_rm_meaning(raw_m: str) -> tuple[str, str]:
    """從 '[介系詞]大約;關於' 抽出 (pos, meaning)"""
    pos_map = {
        "名詞": "n.", "動詞": "v.", "形容詞": "adj.", "副詞": "adv.",
        "介系詞": "prep.", "連接詞": "conj.", "代名詞": "pron.",
        "助動詞": "aux.", "感嘆詞": "interj.", "冠詞": "art.",
        "縮寫": "abbr.", "片語": "phr.", "數詞": "num.",
    }
    found_pos: list[str] = []
    for zh_p, en_p in pos_map.items():
        if f"[{zh_p}]" in raw_m:
            found_pos.append(en_p)
    cleaned = re.sub(r"\[[^\]]+\]", "", raw_m).strip(" ;,")
    pos_str = " / ".join(dict.fromkeys(found_pos)) or "n."
    return pos_str, cleaned


def classify_topic(word: str, pos: str, meaning: str) -> str:
    wl = word.strip().lower()
    # 1. 精準詞彙表優先
    if wl in EXACT_TOPIC_WORDS:
        return EXACT_TOPIC_WORDS[wl]
    # 檢查去複數/過去式的基本形
    for suffix in ("es", "s", "ed", "ing", "ly"):
        if len(wl) > 4 and wl.endswith(suffix):
            stem = wl[: -len(suffix)]
            if stem in EXACT_TOPIC_WORDS:
                return EXACT_TOPIC_WORDS[stem]

    # 2. 依中文釋義關鍵字比對
    m = meaning or ""
    for tid, pattern in ZH_TOPIC_RULES:
        if re.search(pattern, m):
            return tid

    # 3. 依詞性收斂
    pl = (pos or "").lower()
    if any(p in pl for p in ("adj", "形")):
        return "feelings"
    if any(p in pl for p in ("pron", "代")):
        return "people"
    return "actions"


def main() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)

    # 1. 讀取原 repo index.html 內的 14,540 筆已補齊字庫
    html = REF_HTML.read_text(encoding="utf-8")
    match = re.search(r"const BUILTIN_WORDS = (\[.*\]);", html)
    if not match:
        raise RuntimeError("找不到 BUILTIN_WORDS")
    all_ref_words: list[dict] = json.loads(match.group(1))

    cap_rows = [w for w in all_ref_words if w.get("category") == "會考 1200 字"]
    cap_by_key: dict[str, dict] = {w["word"].strip().lower(): w for w in cap_rows}

    def richness(w: dict) -> int:
        return (
            (10 if w.get("category") == "會考 1200 字" else 0)
            + (4 if w.get("commonQEn") and w.get("commonAEn") else 0)
            + (4 if w.get("qEn") and w.get("aEn") else 0)
            + (2 if w.get("secondary") and w.get("secondary") != "無偏義" else 0)
            + (1 if w.get("ipa") else 0)
        )

    best_ref_by_key: dict[str, dict] = {}
    for w in all_ref_words:
        k = w["word"].strip().lower()
        if k not in best_ref_by_key or richness(w) > richness(best_ref_by_key[k]):
            best_ref_by_key[k] = w

    # 2. 取得教育部 108 課綱國中基礎 1200 + 進階 800
    print("正在從 GitHub 讀取 108 課綱國中 2000 字表...")
    moe_bas = parse_rootmemo(gh_fetch_raw("greenhill33/rootmemo", "juniorhighbas.txt"))
    moe_adv = parse_rootmemo(gh_fetch_raw("greenhill33/rootmemo", "juniorhighadv.txt"))
    print(f"  基礎 1200：{len(moe_bas)} 字｜進階 800：{len(moe_adv)} 字")

    # 3. 合併：基礎 1200 + 進階 800 + 原 repo 會考補充字
    all_keys = sorted(set(moe_bas) | set(moe_adv) | set(cap_by_key))
    final_rows: list[dict] = []

    for idx, key in enumerate(all_keys):
        in_bas = key in moe_bas
        in_adv = key in moe_adv
        in_cap = key in cap_by_key

        if in_bas:
            tier = "基礎 1200"
        elif in_adv:
            tier = "進階 800"
        else:
            tier = "會考補充"

        cap_item = cap_by_key.get(key)
        ref_item = best_ref_by_key.get(key)
        hand_item = HANDCRAFTED_64.get(key)

        if cap_item:
            grade = cap_item.get("level") or ("國一" if in_bas else "國二")
            row = {
                "id": f"jh-{idx + 1:04d}",
                "word": cap_item["word"].strip(),
                "ipa": cap_item.get("ipa", "").strip(),
                "pos": cap_item.get("pos", "").strip(),
                "tier": tier,
                "grade": grade,
                "meaning": cap_item.get("meaning", "").strip(),
                "secondary": cap_item.get("secondary", "").strip(),
                "commonQEn": cap_item.get("commonQEn", "").strip(),
                "commonQZh": cap_item.get("commonQZh", "").strip(),
                "commonAEn": cap_item.get("commonAEn", "").strip(),
                "commonAZh": cap_item.get("commonAZh", "").strip(),
                "qEn": cap_item.get("qEn", "").strip(),
                "qZh": cap_item.get("qZh", "").strip(),
                "aEn": cap_item.get("aEn", "").strip(),
                "aZh": cap_item.get("aZh", "").strip(),
                "source": "CAP+MOE" if (in_bas or in_adv) else "CAP補充",
            }
        elif ref_item:
            rm_word, rm_raw_m = moe_bas.get(key) or moe_adv.get(key)
            rm_pos, rm_meaning = clean_rm_meaning(rm_raw_m)
            # 優先保留較自然完整的中文釋義
            meaning = ref_item.get("meaning", "").strip() or rm_meaning
            pos = ref_item.get("pos", "").strip() or rm_pos
            grade = "國一" if in_bas else "國三"
            row = {
                "id": f"jh-{idx + 1:04d}",
                "word": rm_word if rm_word[0].isupper() else ref_item["word"].strip(),
                "ipa": ref_item.get("ipa", "").strip(),
                "pos": pos,
                "tier": tier,
                "grade": grade,
                "meaning": meaning,
                "secondary": ref_item.get("secondary", "").strip(),
                "commonQEn": ref_item.get("commonQEn", "").strip(),
                "commonQZh": ref_item.get("commonQZh", "").strip(),
                "commonAEn": ref_item.get("commonAEn", "").strip(),
                "commonAZh": ref_item.get("commonAZh", "").strip(),
                "qEn": ref_item.get("qEn", "").strip(),
                "qZh": ref_item.get("qZh", "").strip(),
                "aEn": ref_item.get("aEn", "").strip(),
                "aZh": ref_item.get("aZh", "").strip(),
                "source": "MOE+Enriched",
            }
        elif hand_item:
            grade = "國一" if in_bas else "國三"
            row = {
                "id": f"jh-{idx + 1:04d}",
                "word": hand_item["word"],
                "ipa": hand_item["ipa"],
                "pos": hand_item["pos"],
                "tier": tier,
                "grade": grade,
                "meaning": hand_item["meaning"],
                "secondary": hand_item["secondary"],
                "commonQEn": hand_item["commonQEn"],
                "commonQZh": hand_item["commonQZh"],
                "commonAEn": hand_item["commonAEn"],
                "commonAZh": hand_item["commonAZh"],
                "qEn": hand_item["qEn"],
                "qZh": hand_item["qZh"],
                "aEn": hand_item["aEn"],
                "aZh": hand_item["aZh"],
                "source": "MOE手寫補齊",
            }
        else:
            rm_word, rm_raw_m = moe_bas.get(key) or moe_adv.get(key)
            rm_pos, rm_meaning = clean_rm_meaning(rm_raw_m)
            row = {
                "id": f"jh-{idx + 1:04d}",
                "word": rm_word,
                "ipa": "",
                "pos": rm_pos,
                "tier": tier,
                "grade": "國一" if in_bas else "國三",
                "meaning": rm_meaning,
                "secondary": "無偏義",
                "commonQEn": "", "commonQZh": "", "commonAEn": "", "commonAZh": "",
                "qEn": "", "qZh": "", "aEn": "", "aZh": "",
                "source": "MOE",
            }

        row["topic"] = classify_topic(row["word"], row["pos"], row["meaning"])
        final_rows.append(row)

    # 統計驗證
    tier_counts = Counter(r["tier"] for r in final_rows)
    topic_counts = Counter(r["topic"] for r in final_rows)
    has_ipa = sum(1 for r in final_rows if r["ipa"])
    has_common = sum(1 for r in final_rows if r["commonQEn"] and r["commonAEn"])
    has_sec = sum(1 for r in final_rows if r["secondary"] and r["secondary"] != "無偏義")
    has_sec_dlg = sum(1 for r in final_rows if r["qEn"] and r["aEn"])

    print(f"\n=== 建置完成：共 {len(final_rows)} 字 ===")
    print("分級統計：", dict(tier_counts))
    print(f"涵蓋度：IPA={has_ipa}/{len(final_rows)}, 常用漫畫對話={has_common}/{len(final_rows)}, 進階/偏義={has_sec}/{len(final_rows)}, 偏義對話={has_sec_dlg}/{len(final_rows)}")
    print("\n12 大主題分布：")
    topic_name_map = {t["id"]: f"{t['icon']} {t['name']}" for t in TOPICS}
    for t in TOPICS:
        tid = t["id"]
        samples = [r["word"] for r in final_rows if r["topic"] == tid][:8]
        print(f"  {topic_name_map[tid]:<14} {topic_counts[tid]:>4} 字 | 範例: {', '.join(samples)}")

    # 輸出 JSON（含 topics metadata 與 words，體積精簡）
    out_json = DATA_DIR / "junior_2000.json"
    payload = {
        "meta": {
            "title": "國中 2000 單字漫畫館",
            "total": len(final_rows),
            "tiers": dict(tier_counts),
        },
        "topics": TOPICS,
        "words": final_rows,
    }
    out_json.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"\n已輸出 JSON：{out_json}（{out_json.stat().st_size / 1024:.1f} KB）")

    # 輸出 CSV（方便用 Excel / Google Sheet 檢視或擴充）
    out_csv = DATA_DIR / "junior_2000.csv"
    fieldnames = [
        "id", "word", "ipa", "pos", "tier", "grade", "topic",
        "meaning", "secondary",
        "commonQEn", "commonQZh", "commonAEn", "commonAZh",
        "qEn", "qZh", "aEn", "aZh", "source",
    ]
    with out_csv.open("w", encoding="utf-8-sig", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(final_rows)
    print(f"已輸出 CSV ：{out_csv}（{out_csv.stat().st_size / 1024:.1f} KB）")


if __name__ == "__main__":
    main()
