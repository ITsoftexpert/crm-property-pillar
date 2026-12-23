// Curated tour narration. Hinglish uses phonetic Devanagari for Indian speech engines.
window.PillarVoice = (() => {
  const narration = {
    Overview: {
      hindi:
        "ऊपर अपनी कंपनी का नाम देखें। सही कार्यक्षेत्र चुनने के बाद ही आगे बढ़ें।",
      hi: "सबसे पहले ऊपर वर्कस्पेस चेक करें। यहाँ से आप अपनी कंपनी स्विच कर सकते हैं।",
    },
    Team: {
      hindi:
        "यहाँ अपनी टीम के सदस्य और उनकी भूमिकाएँ देखें। नया सदस्य जोड़ने से पहले उसका ईमेल जाँच लें।",
      hi: "टीम में मेंबर्स और उनके रोल्स चेक करें। ओनर यहाँ से इनवाइट कोड बना सकते हैं।",
    },
    Inventory: {
      hindi: "यहाँ परियोजना के अनुसार उपलब्ध मकान, उनका मूल्य और स्थिति देखें।",
      hi: "इन्वेंटरी में प्रोजेक्ट के हिसाब से यूनिट्स, प्राइस और स्टेटस चेक करें।",
    },
    Pipeline: {
      hindi:
        "नया ग्राहक जोड़ने से पहले उसका फ़ोन नंबर खोजें। फिर प्लस लीड चुनें और अगली बातचीत की तारीख तय करें।",
      hi: "पाइपलाइन में पहले फोन नंबर सर्च करें। फिर प्लस लीड से नया कस्टमर ऐड करें और फॉलो अप सेट करें।",
    },
    "AI Sales": {
      hindi:
        "यहाँ ग्राहकों की बातचीत देखें। अभ्यास के लिए अलग परीक्षण खाते में काल्पनिक जानकारी का उपयोग करें।",
      hi: "ए आई सेल्स में कस्टमर चैट्स देखें। टेस्ट चैट के लिए अलग टेस्ट वर्कस्पेस और डमी डेटा यूज़ करें।",
    },
    "Site visits": {
      hindi:
        "पहले ग्राहक और परियोजना चुनें। फिर मिलने का समय और ज़िम्मेदार कर्मचारी तय करें।",
      hi: "शेड्यूल विज़िट में लीड और प्रोजेक्ट सिलेक्ट करें। होस्ट और फ्यूचर टाइम सेट करें।",
    },
    Bookings: {
      hindi:
        "यहाँ ग्राहक की बुकिंग और बकाया राशि देखें। रसीद बनाने से पहले भुगतान की पुष्टि करें।",
      hi: "बुकिंग्स में बायर और यूनिट मैच करें। पेमेंट कन्फर्म होने पर ही रिसीट रिकॉर्ड करें।",
    },
    Payments: {
      hindi:
        "भुगतान का विवरण देखने के लिए लेनदेन की संख्या खोजें और रसीद खोलें।",
      hi: "पेमेंट्स में ट्रांज़ैक्शन रेफरेंस सर्च करें। व्यू स्लिप से रिसीट खोलें।",
    },
    Brokers: {
      hindi: "यहाँ दलाल का नाम, संपर्क और कमीशन का प्रतिशत जाँचें।",
      hi: "ब्रोकर्स में नाम, फोन और कमीशन सेट करें। डील के बाद पेआउट चेक करें।",
    },
    Projects: {
      hindi:
        "परियोजना का पृष्ठ साझा करने से पहले विवरण और मूल्य सूची जाँच लें।",
      hi: "प्रोजेक्ट पेज की डिटेल्स और कॉस्ट शीट चेक करें। फिर ही लिंक शेयर करें।",
    },
    Partners: {
      hindi: "खरीदार का पंजीकरण करने से पहले सही साझेदार और परियोजना चुनें।",
      hi: "बायर रजिस्टर करने से पहले पार्टनर और प्रोजेक्ट मैच करें।",
    },
    "Check-in": {
      hindi: "आगंतुक के आने पर तय समय और प्रवेश का क्यू आर कोड जाँचें।",
      hi: "चेक इन में विज़िट के टाइम और गेट क्यू आर कोड को वेरिफाई करें।",
    },
    Recovery: {
      hindi:
        "यहाँ किश्त की राशि, निर्माण की अवस्था और भुगतान की अंतिम तारीख जाँचें।",
      hi: "रिकवरी में प्रोजेक्ट माइलस्टोन, ड्यू अमाउंट और ड्यू डेट चेक करें।",
    },
    Incentives: {
      hindi:
        "प्रोत्साहन राशि बाँटने से पहले हर कर्मचारी का हिस्सा और कुल राशि जाँचें।",
      hi: "इंसेंटिव्स में डील स्प्लिट लॉक करने से पहले टीम का शेयर और टोटल चेक करें।",
    },
    Resale: {
      hindi: "मकान की दोबारा बिक्री या किराये की जानकारी मूल विवरण से मिलाएँ।",
      hi: "रीसेल या रेंटल लिस्टिंग सेव करने से पहले प्राइस और एरिया वेरिफाई करें।",
    },
    EOI: {
      hindi:
        "खरीदार की रुचि दर्ज करने के बाद जमा राशि को बैंक के विवरण से मिलाएँ।",
      hi: "ई ओ आई में बायर का डिपॉज़िट बैंक रिकॉर्ड से मैच करें। फिर अलॉटमेंट देखें।",
    },
    Loans: {
      hindi:
        "गृह ऋण के लिए सही आवेदक और रोज़गार का प्रकार चुनें। माँगे गए दस्तावेज़ ही जोड़ें।",
      hi: "होम लोन में बायर और एम्प्लॉयमेंट टाइप चेक करें। चेकलिस्ट के हिसाब से डॉक्यूमेंट्स ऐड करें।",
    },
    "Buyer portal": {
      hindi: "खरीदार को प्रवेश देने से पहले उसका पंजीकृत फ़ोन नंबर जाँचें।",
      hi: "बायर पोर्टल का लिंक शेयर करने से पहले रजिस्टर्ड फोन नंबर वेरिफाई करें।",
    },
    "Marketing kit": {
      hindi:
        "साझेदार के साथ प्रचार पृष्ठ साझा करने से पहले नाम और संपर्क विवरण जाँचें।",
      hi: "मार्केटिंग किट में प्रोजेक्ट और ब्रोकर सिलेक्ट करें। ब्रांडिंग चेक करके पेज शेयर करें।",
    },
    Communication: {
      hindi:
        "कॉल का अभ्यास करने के लिए परीक्षण ग्राहक चुनें। असली कॉल से पहले सहमति लें।",
      hi: "कम्युनिकेशन में टेस्ट लीड से लोकल कॉल ट्राई करें। लाइव कॉल से पहले कन्सेंट चेक करें।",
    },
    Automations: {
      hindi:
        "नया स्वचालित कार्य बनाने के लिए शुरुआत की घटना चुनें। चालू करने से पहले हर चरण जाँचें।",
      hi: "न्यू वर्कफ्लो में ट्रिगर और एक्शन्स सेट करें। पब्लिश करने से पहले टेस्ट पाथ चलाएँ।",
    },
    "Lead conversion": {
      hindi: "पुराने ग्राहकों से दोबारा संपर्क करने से पहले उनकी सहमति जाँचें।",
      hi: "लीड कन्वर्ज़न में रिकवरी प्रीव्यू खोलें। व्हाट्सऐप भेजने से पहले कन्सेंट चेक करें।",
    },
    "Sales performance": {
      hindi:
        "एक ही अवधि के लिए बिक्री दल के नतीजों की तुलना करें। छूटे हुए ग्राहकों की सूची देखें।",
      hi: "सेल्स परफॉर्मेंस में स्कोर्स रिफ्रेश करें। लीड लीकेज और कोचिंग पॉइंट्स देखें।",
    },
    "Command Center": {
      hindi: "यहाँ तारीख चुनकर कारोबार का सारांश और बिक्री का अनुमान देखें।",
      hi: "कमांड सेंटर में डेट सिलेक्ट करें। डेली ब्रीफ और रेवेन्यू फोरकास्ट चेक करें।",
    },
    Workforce: {
      hindi:
        "हर सहायक की ज़िम्मेदारी और अधिकार जाँचें। फिर मंज़ूरी के लिए रुके काम देखें।",
      hi: "वर्कफोर्स में ए आई एजेंट्स के रोल्स और परमिशन्स चेक करें। पेंडिंग अप्रूवल्स देखें।",
    },
    "Growth Hub": {
      hindi:
        "नया प्रचार अभियान बनाने के लिए परियोजना और उसका उद्देश्य तय करें।",
      hi: "ग्रोथ हब में कैंपेन नेम, प्रोजेक्ट और एडिटर सिलेक्ट करें। फिर ब्रीफ सेव करें।",
    },
    "Content Factory": {
      hindi:
        "प्रचार सामग्री की तारीखें चुनें। प्रकाशित करने से पहले हर चित्र और वीडियो देखें।",
      hi: "कंटेंट फैक्ट्री में कैलेंडर बनाएँ। पोस्ट्स और रील्स को पब्लिश करने से पहले प्रीव्यू करें।",
    },
    "Live channels": {
      hindi: "अपना अधिकृत व्यावसायिक खाता चुनें और दी जा रही अनुमतियाँ पढ़ें।",
      hi: "लाइव चैनल्स में सही बिज़नेस अकाउंट कनेक्ट करें और परमिशन्स रिव्यू करें।",
    },
    "Performance Ads": {
      hindi: "विज्ञापन का खर्च तय करने से पहले दर्शक और वेबसाइट का पता जाँचें।",
      hi: "परफॉर्मेंस ऐड्स में टारगेट ऑडियंस, लैंडिंग पेज और बजट चेक करें।",
    },
    Packages: {
      hindi:
        "सेवाएँ चुनें और भुगतान से पहले कुल राशि तथा नवीनीकरण की शर्तें पढ़ें।",
      hi: "पैकेज में सर्विस मॉड्यूल्स चुनें। चेक आउट से पहले टोटल और रिन्यूअल चेक करें।",
    },
    "AI Agency Manager": {
      hindi: "चुनी गई सेवा का काम और गुणवत्ता जाँच के परिणाम यहाँ देखें।",
      hi: "ए आई एजेंसी मैनेजर में सर्विस पैकेज, प्रोडक्शन क्यू और क्वालिटी चेक्स देखें।",
    },
    Deliveries: {
      hindi:
        "काम का नवीनतम संस्करण खोलें। कमी हो तो बदलाव माँगें, फिर अंतिम मंज़ूरी दें।",
      hi: "डिलीवरीज़ में लेटेस्ट वर्ज़न रिव्यू करें। ज़रूरत हो तो रिक्वेस्ट चेंजेज़ चुनें।",
    },
    "My assignments": {
      hindi: "यहाँ अपने काम, ग्राहक और अंतिम तारीख की जानकारी देखें।",
      hi: "माय असाइनमेंट्स में टास्क, क्लाइंट और डेडलाइन देखें। फिर स्टार्ट टास्क चुनें।",
    },
    Companies: {
      hindi:
        "किसी कंपनी की पहुँच बदलने से पहले उसके खाते और सदस्यता की पुष्टि करें।",
      hi: "कंपनीज़ में अकाउंट और सब्सक्रिप्शन वेरिफाई करें। फिर एक्सेस रिव्यू करें।",
    },
    "Agency tasks": {
      hindi: "काम बाँटने से पहले कर्मचारी की उपलब्धता और समय सीमा जाँचें।",
      hi: "एजेंसी टास्क्स में टीम का वर्कलोड और डेडलाइन्स चेक करके काम असाइन करें।",
    },
    Plans: {
      hindi: "यहाँ सदस्यता की अवधि और उपयोग की सीमाएँ जाँचें।",
      hi: "प्लान्स में सब्सक्रिप्शन और यूसेज लिमिट्स चेक करें।",
    },
    Integrations: {
      hindi:
        "बाहरी सेवाओं का संपर्क और अनुमतियाँ जाँचें। गोपनीय कुंजी किसी के साथ साझा न करें।",
      hi: "इंटीग्रेशन्स में कनेक्शन स्टेटस और परमिशन्स चेक करें। ए पी आई कीज़ प्राइवेट रखें।",
    },
    Activity: {
      hindi:
        "यहाँ समय के अनुसार हाल के बदलाव देखें और ज़िम्मेदार व्यक्ति की पुष्टि करें।",
      hi: "ऐक्टिविटी में टाइम और यूज़र के हिसाब से रीसेंट चेंजेज़ ट्रैक करें।",
    },
    Security: {
      hindi:
        "अपने खाते की सुरक्षा के लिए दो चरणों वाला सत्यापन चालू करें। आपातकालीन कोड सुरक्षित रखें।",
      hi: "सिक्योरिटी में टू स्टेप वेरिफिकेशन सेट करें। रिकवरी कोड्स सेफ़ रखें।",
    },
  };
  const names = {
    auto: "Auto",
    en: "English",
    hi: "Hinglish",
    hindi: "हिन्दी",
  };
  const synth = window.speechSynthesis;
  const prefs = () =>
    s?.u?.voicePrefs || {
      listen: "auto",
      mic: "auto",
      rate: 0.95,
      automatic: true,
      speakers: Object.fromEntries(
        ["en", "hi", "hindi"].map((lang) => [
          lang,
          s?.u?.neuralSpeech ? "kokoro:hf_beta" : "",
        ]),
      ),
    };
  const available = () =>
    synth?.getVoices().filter((v) => v.localService) || [];
  const pool = (lang) => {
    const code = lang === "en" ? "en" : "hi";
    const voices = available();
    const match = voices.filter((v) => v.lang.split(/[-_]/)[0] === code);
    return match.sort(
      (a, b) =>
        Number(/[-_]IN$/i.test(b.lang)) - Number(/[-_]IN$/i.test(a.lang)),
    );
  };
  function choose(lang, config = prefs()) {
    const list = pool(lang);
    return list.find((v) => v.name === config.speakers[lang]) || list[0];
  }
  const neural = {
    en: {
      af_heart: "Heart · Female",
      af_bella: "Bella · Female",
      am_michael: "Michael · Male",
      am_echo: "Echo · Male",
    },
    hindi: {
      hf_alpha: "Alpha · Female",
      hf_beta: "Beta · Female",
      hm_omega: "Omega · Male",
      hm_psi: "Psi · Male",
    },
  };
  const catalog = (lang) =>
    lang === "en" ? { ...neural.en, ...neural.hindi } : neural.hindi;
  const studio = {
    "indic:female": "Divya / Mary · Female",
    "indic:male": "Rohit / Thoma · Male",
  };
  const isStudio = (id) => Object.hasOwn(studio, id);
  function suggested(lang, allowStudio = false) {
    const id = prefs().speakers[lang]?.replace(/^kokoro:/, "");
    if (isStudio(id))
      return (allowStudio && s.u.indicSpeech) ||
        (!allowStudio && lang !== "en" && s.u.indicLive)
        ? id
        : id === "indic:male"
          ? "hm_omega"
          : "hf_beta";
    return Object.hasOwn(neural.hindi, id) ? id : "";
  }
  function picker(label, defaultName, lang = "en", allowStudio = false) {
    const phone = !allowStudio && s?.u?.indicLive;
    if (!s?.u?.neuralSpeech && !phone && !(allowStudio && s?.u?.indicSpeech))
      return "";
    const options = Object.entries(s.u.neuralSpeech ? neural.hindi : {})
      .map(
        ([id, name]) =>
          '<option value="' +
          id +
          '"' +
          (id === suggested(lang, allowStudio) ? " selected" : "") +
          ">" +
          name +
          "</option>",
      )
      .join("");
    return (
      '<div class="pv-out"><label>' +
      label +
      '<select name="speaker"><option value="">' +
      defaultName +
      '</option><optgroup label="Kokoro · Indian AI voices">' +
      options +
      (phone
        ? '</optgroup><optgroup data-live label="Indic Parler · Hindi and Hinglish" ' +
          (lang === "en" ? "disabled" : "") +
          ">" +
          ["indic:female", "indic:male"]
            .map(
              (id) =>
                '<option value="' +
                id +
                '"' +
                (id === suggested(lang) ? " selected" : "") +
                ">" +
                (id === "indic:female" ? "Divya · Female" : "Rohit · Male") +
                "</option>",
            )
            .join("")
        : allowStudio && s.u.indicSpeech
          ? '</optgroup><optgroup label="Indic Parler · slower studio render">' +
            Object.entries(studio)
              .map(
                ([id, name]) =>
                  '<option value="' +
                  id +
                  '"' +
                  (id === suggested(lang, true) ? " selected" : "") +
                  ">" +
                  name +
                  "</option>",
              )
              .join("")
          : "") +
      '</optgroup></select></label><button class="ghost" type="button" data-voice-preview>Preview AI voice</button><small role="status">Check the speaker before confirming. Mute affects previews only.</small></div>'
    );
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest?.("[data-voice-preview]");
    if (!b) return;
    const f = b.form,
      speaker = f.elements.speaker.value,
      note = b.parentElement.querySelector("small");
    if (b.dataset.playing) {
      stop();
      return;
    }
    if (!speaker) {
      note.textContent = "Choose an AI speaker first.";
      return;
    }
    const language = f.elements.lang?.value || f.elements.voice?.value;
    const lang =
      { "hi-IN": "hindi", Hindi: "hindi", hinglish: "hi", Hinglish: "hi" }[
        language
      ] || "en";
    const text = f.elements.lang
      ? {
          hi: "नमस्ते। मैं ए आई प्रॉपर्टी सहायक हूँ। आपका बजट क्या है? या कोई प्रोजेक्ट पसंद है?",
          hindi:
            "नमस्ते। मैं ए आई प्रॉपर्टी सहायक हूँ। अपना बजट या प्रोजेक्ट बताइए।",
          en: "Hello, this is the AI property assistant. What budget or project do you have in mind?",
        }
      : {
          hi: "आपका सोफ़ा नए घर में फिट होगा? फ्लोर प्लान पर एक बार कमरे का साइज़ चेक कर लीजिए।",
          hindi: "घर खरीदने से पहले एक बार कमरों का नाप ज़रूर देख लीजिए।",
          en: "Will your sofa fit? Check the room dimensions before you plan your move.",
        };
    stop();
    b.dataset.playing = "yes";
    b.textContent = "Stop preview";
    note.textContent = "Sample only. Nothing will be sent.";
    speak(
      text[lang],
      lang,
      (err) => {
        delete b.dataset.playing;
        b.textContent = "Preview AI voice";
        note.textContent =
          err || "Preview stopped. No call or publication made.";
      },
      {
        ...prefs(),
        rate: 1,
        sample: true,
        phone: !!f.elements.lang,
        speakers: { [lang]: isStudio(speaker) ? speaker : "kokoro:" + speaker },
      },
    );
  });
  document.addEventListener("change", (e) => {
    const form = e.target.form;
    const speaker =
      form?.querySelector?.("[data-voice-preview]") && form.elements.speaker;
    if (speaker && e.target.name === "lang") {
      const group = speaker.querySelector("[data-live]");
      if (group) {
        group.disabled = e.target.value === "en-IN";
        if (group.disabled && isStudio(speaker.value)) {
          speaker.value = "";
          delete speaker.dataset.manual;
        }
      }
    }
    if (speaker && e.target === speaker) speaker.dataset.manual = "yes";
    if (
      speaker &&
      !speaker.dataset.manual &&
      ["voice", "lang"].includes(e.target.name)
    ) {
      const lang =
        { "hi-IN": "hindi", Hindi: "hindi", hinglish: "hi", Hinglish: "hi" }[
          e.target.value
        ] || "en";
      speaker.value = suggested(lang, !!form.elements.voice);
    }
    if (
      ["voice", "lang", "speaker"].includes(e.target.name) &&
      e.target.form?.querySelector("[data-voice-preview]")
    )
      stop();
  });
  let current, sheet;
  function stop() {
    if (!current) return;
    const old = current;
    current = null;
    clearTimeout(old.timer);
    old.controller?.abort();
    if (old.audio) {
      old.audio.onended = old.audio.onerror = null;
      old.audio.pause();
      old.audio.removeAttribute("src");
    }
    if (old.utter) {
      old.utter.onend = old.utter.onerror = null;
      synth?.cancel();
    }
    old.finish?.("");
  }
  function speak(text, lang, finish, config = prefs()) {
    stop();
    const speech = (current = { finish });
    const end = (error = "") => {
      if (current !== speech) return;
      current = null;
      finish?.(error);
    };
    if (config.muted) return end("Voice muted. Unmute in Voice settings.");
    const id = config.speakers[lang]?.replace(/^kokoro:/, "");
    if (isStudio(id) && !s.u.indicSpeech)
      return end("Indic Parler unavailable. Choose Kokoro in Voice settings.");
    if (
      isStudio(id) ||
      (config.speakers[lang]?.startsWith("kokoro:") &&
        Object.hasOwn(catalog(lang), id))
    ) {
      const account = s.u.id;
      const play = async (rest) => {
        if (current !== speech) return;
        rest = rest.trim();
        if (!rest) return end();
        let size = rest.length;
        if (size > 210) {
          const part = rest.slice(0, 210);
          size =
            Math.max(...[".", "।", "?", "!"].map((x) => part.lastIndexOf(x))) +
            1;
          if (size < 65) size = part.lastIndexOf(" ");
          if (size < 1) size = 210;
        }
        const chunk = rest.slice(0, size);
        if (!/[\p{L}\p{N}]/u.test(chunk)) return play(rest.slice(size));
        try {
          speech.controller = new AbortController();
          const { wav } = await api(
            "speak",
            {
              account,
              lang,
              voice: id,
              text: chunk,
              sample: config.sample === true,
              phone: config.phone === true,
            },
            speech.controller.signal,
          );
          if (current !== speech || s?.u?.id !== account) return end();
          const audio = (speech.audio = new Audio(
            "data:audio/wav;base64," + wav,
          ));
          audio.playbackRate = config.rate;
          audio.onended = () => play(rest.slice(size));
          audio.onerror = () => end("Audio unavailable. Try Replay.");
          await audio.play();
        } catch (e) {
          end(
            e.name === "NotAllowedError"
              ? "Allow audio in your browser and tap Replay."
              : e.message,
          );
        }
      };
      return void play(text);
    }
    const start = (wait) => {
      if (current !== speech) return;
      if (!synth || !window.SpeechSynthesisUtterance)
        return end("Voice playback unavailable in this browser.");
      const voice = choose(lang, config);
      if (!voice && wait) {
        speech.timer = setTimeout(() => start(false), 1000);
        return;
      }
      if (!voice)
        return end(
          "Install a local " +
            (lang === "en" ? "English" : "Hindi") +
            " voice on this device, then retry.",
        );
      const u = (speech.utter = new SpeechSynthesisUtterance(text));
      u.voice = voice;
      u.lang = voice.lang;
      u.rate = config.rate;
      u.onend = () => end();
      u.onerror = () =>
        end("Playback unavailable. Check your device voice and try Replay.");
      try {
        synth.speak(u);
      } catch {
        u.onerror();
      }
    };
    start(true);
  }
  function sample(mode) {
    return mode === "hindi"
      ? "स्वागत है। हर चरण में हम आपको सही बटन दिखाएँगे।"
      : mode === "hi"
        ? "वेलकम। हर स्टेप पर सही बटन हाइलाइट होगा।"
        : "Welcome. I’ll explain each step and highlight the control to use.";
  }
  function settings(onChange) {
    if (sheet || !s?.u) return;
    stop();
    const user = s.u.id;
    const dialog = (sheet = document.createElement("dialog"));
    dialog.className = "pv-sheet";
    dialog.setAttribute("aria-label", "Voice settings");
    dialog.innerHTML =
      '<div class="pv-heading"><strong>Voice settings</strong><button type="button" aria-label="Close voice settings" class="ghost">×</button></div><p>Choose how you hear the tour and new assistant replies. These preferences follow your account.</p><form><label>Listen in<select name="listen"></select></label><label>Voice · AI or device<select name="speaker"></select></label><div class="pv-pair"><label>Playback speed<select name="rate"></select></label><label>Microphone language<select name="mic"></select></label></div><label class="pv-check"><input type="checkbox" name="muted"> Mute all assistant and tour audio</label><label class="pv-check"><input type="checkbox" name="automatic"> Speak each tour step automatically</label><p class="pv-notice" aria-live="polite"></p><div class="pv-actions"><button type="button" class="ghost">Preview voice</button><button type="submit">Save voice settings</button></div></form>';
    const applyAll = document.createElement("button");
    applyAll.type = "button";
    applyAll.className = "ghost";
    applyAll.textContent = "Use this voice for all three languages";
    const form = dialog.querySelector("form"),
      { listen, mic, rate, speaker, automatic, muted } = form.elements,
      notice = dialog.querySelector(".pv-notice"),
      preview = form.querySelector("button"),
      save = form.querySelector("[type=submit]");
    const config = prefs(),
      speakers = { ...config.speakers };
    const mode = () => (listen.value === "auto" ? "en" : listen.value);
    const values = () => ({
      listen: listen.value,
      mic: mic.value,
      rate: Number(rate.value),
      muted: muted.checked,
      automatic: automatic.checked,
      speakers,
    });
    for (const [k, name] of Object.entries(names)) {
      listen.add(new Option(k === "auto" ? "Auto · follow reply" : name, k));
      mic.add(new Option(name, k));
    }
    for (const n of [0.8, 0.95, 1, 1.15, 1.3])
      rate.add(new Option(n + "×", String(n)));
    listen.value = config.listen;
    mic.value = config.mic;
    rate.value = String(config.rate);
    automatic.checked = config.automatic;
    muted.checked = !!config.muted;
    speaker.closest("label").after(applyAll);
    applyAll.onclick = () => {
      stop();
      for (const lang of ["en", "hindi", "hi"]) speakers[lang] = speaker.value;
      notice.textContent =
        "Save to use this speaker across the CRM. New calls and reels can still override it.";
    };
    function populate() {
      const list = pool(mode()),
        chosen = speakers[mode()];
      speaker.replaceChildren(new Option("Device default", ""));
      for (const v of list)
        speaker.add(new Option(v.name + " · " + v.lang, v.name));
      if (s.u.neuralSpeech) {
        const group = document.createElement("optgroup");
        group.label = "Kokoro · local AI voices";
        for (const [id, label] of Object.entries(catalog(mode())))
          group.append(
            new Option(
              label +
                (mode() === "en" && id.startsWith("h") ? " · India" : " · AI"),
              "kokoro:" + id,
            ),
          );
        speaker.insertBefore(group, speaker.options[1] || null);
      }
      if (s.u.indicSpeech) {
        const group = document.createElement("optgroup");
        group.label = "AI4Bharat Indic Parler · slower";
        for (const [id, label] of Object.entries(studio)) {
          const [pair, gender] = label.split(" · ");
          group.append(
            new Option(
              pair.split(" / ")[mode() === "en" ? 1 : 0] + " · " + gender,
              id,
            ),
          );
        }
        speaker.insertBefore(
          group,
          speaker.querySelector(":scope > option:nth-of-type(2)"),
        );
      }
      const unavailable =
        chosen && !Array.from(speaker.options).some((o) => o.value === chosen);
      if (unavailable)
        speaker.add(new Option(chosen + " · unavailable", chosen));
      speaker.value = chosen;
      applyAll.hidden =
        !s.u.neuralSpeech ||
        !chosen?.startsWith("kokoro:") ||
        !Object.hasOwn(neural.hindi, chosen.slice(7));
      if (isStudio(chosen) && s.u.indicSpeech) applyAll.hidden = false;
      const ai = isStudio(chosen) || chosen?.startsWith("kokoro:");
      preview.disabled = muted.checked || (ai ? unavailable : !list.length);
      automatic.disabled = muted.checked;
      notice.textContent = muted.checked
        ? "Audio is muted. Uncheck to preview a voice."
        : ai && unavailable
          ? "AI voice pack is unavailable. Choose a device voice."
          : isStudio(chosen)
            ? "New speech may take a minute or longer. Divya pairs with Mary, Rohit with Thoma. Hindi and Hinglish calls can use Divya or Rohit on a Mac with live voices enabled."
            : ai
              ? "Generated locally. New calls and reels suggest your saved Indian voice. You can change it before confirming."
              : !list.length
                ? "Select an AI voice or install a matching device voice."
                : "Choose a speaker for each language. Auto previews English and follows the reply language.";
    }
    muted.onchange = () => {
      stop();
      populate();
    };
    listen.onchange = () => {
      stop();
      populate();
    };
    speaker.onchange = () => {
      stop();
      speakers[mode()] = speaker.value;
      populate();
    };
    rate.onchange = stop;
    preview.onclick = () => {
      if (current) {
        stop();
        return;
      }
      preview.textContent = "Stop preview";
      speak(
        speaker.value.startsWith("kokoro:")
          ? {
              hindi: "नमस्ते। क्या आप कल घर देखने आना चाहेंगे?",
              hi: "आपको फ्लैट पसंद आया? चलिए, साइट विज़िट प्लान करते हैं।",
              en: "Hello! Would you like to visit the property tomorrow?",
            }[mode()]
          : sample(mode()),
        mode(),
        (error) => {
          preview.textContent = "Preview voice";
          if (error) notice.textContent = error;
        },
        { ...values(), sample: true },
      );
    };
    function dismiss() {
      if (sheet !== dialog) return;
      synth?.removeEventListener?.("voiceschanged", populate);
      stop();
      sheet = null;
      dialog.close();
      dialog.remove();
    }
    dialog.querySelector("button").onclick = dismiss;
    dialog.oncancel = (e) => {
      e.preventDefault();
      dismiss();
    };
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (save.disabled) return;
      save.disabled = true;
      stop();
      try {
        const saved = await api("voiceprefs", { account: user, ...values() });
        if (!s?.u || user !== s.u.id) return;
        s.u.voicePrefs = saved;
        dismiss();
        onChange?.(saved);
      } catch (err) {
        notice.textContent = err.message;
      } finally {
        save.disabled = false;
      }
    };
    document.body.append(dialog);
    dialog.showModal();
    populate();
    synth?.addEventListener?.("voiceschanged", populate);
  }
  function tourText(guide, language) {
    const topic = guide.tab || guide.screen;
    if (language !== "en" && narration[topic])
      return narration[topic][language];
    return topic + ". " + guide.en[0];
  }
  available();
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stop();
  });
  window.addEventListener("pagehide", stop);
  return {
    settings,
    picker,
    speakerName: (id) => studio[id] || neural.hindi[id] || "",
    prefs,
    speak,
    stop,
    choose,
    tourText,
    names,
    cancel: () => {
      stop();
      sheet?.querySelector("button")?.click();
    },
  };
})();
