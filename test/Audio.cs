using System;
using System.IO;
using System.Speech.Synthesis;
using System.Speech.AudioFormat;

static class AudioTest {
    static void Main() {
        using (var synth=new SpeechSynthesizer()) {
            synth.SelectVoiceByHints(VoiceGender.Female,VoiceAge.Adult,0,System.Globalization.CultureInfo.GetCultureInfo("zh-CN"));
            synth.Rate=3;
            var phrases=new[]{"输入春天来了","输入天气很好","停下","改成输入夏天来了","打开记事本然后输入春天来了","取消","暂停监听","向下滚动一页","停止","不对改成输入明天见"};
            for(int i=0;i<phrases.Length;i++) {
                using(var buffer=new MemoryStream()) {
                    synth.SetOutputToAudioStream(buffer,new SpeechAudioFormatInfo(16000,AudioBitsPerSample.Sixteen,AudioChannel.Mono));
                    synth.Speak(phrases[i]);
                    synth.SetOutputToNull();
                    File.WriteAllBytes(".work/phrase"+i+".pcm",buffer.ToArray());
                }
            }
        }
    }
}
