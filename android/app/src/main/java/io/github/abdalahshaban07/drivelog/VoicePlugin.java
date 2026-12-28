package io.github.abdalahshaban07.drivelog;

import android.Manifest;
import android.content.Intent;
import android.os.Bundle;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;

/**
 * The native half of src/app/core/voice.ts: the phone's own speech recognition.
 * Says every word as it is heard, and always says how listening ended.
 */
@CapacitorPlugin(
    name = "Voice",
    permissions = @Permission(alias = VoicePlugin.MICROPHONE, strings = { Manifest.permission.RECORD_AUDIO })
)
public class VoicePlugin extends Plugin implements RecognitionListener {

    static final String MICROPHONE = "microphone";

    private SpeechRecognizer recognizer;

    @PluginMethod
    public void available(PluginCall call) {
        JSObject result = new JSObject();
        result.put("available", SpeechRecognizer.isRecognitionAvailable(getContext()));
        call.resolve(result);
    }

    @PluginMethod
    public void start(PluginCall call) {
        if (getPermissionState(MICROPHONE) == PermissionState.GRANTED) {
            listen(call);
        } else {
            requestPermissionForAlias(MICROPHONE, call, "permissionAnswered");
        }
    }

    @PermissionCallback
    private void permissionAnswered(PluginCall call) {
        if (getPermissionState(MICROPHONE) == PermissionState.GRANTED) {
            listen(call);
        } else {
            ended("not-allowed");
            call.resolve();
        }
    }

    /** Finishes the sentence: what was heard so far still arrives. */
    @PluginMethod
    public void stop(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (recognizer != null) {
                recognizer.stopListening();
            }
            call.resolve();
        });
    }

    /** Drops the sentence. Nothing arrives after this. */
    @PluginMethod
    public void cancel(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            close();
            call.resolve();
        });
    }

    private void listen(PluginCall call) {
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE, call.getString("language", "ar-EG"))
            .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
        // SpeechRecognizer works on the main thread only.
        getActivity().runOnUiThread(() -> {
            close();
            recognizer = SpeechRecognizer.createSpeechRecognizer(getContext());
            recognizer.setRecognitionListener(this);
            recognizer.startListening(intent);
            call.resolve();
        });
    }

    private void close() {
        if (recognizer != null) {
            recognizer.destroy();
            recognizer = null;
        }
    }

    private void heard(Bundle results, boolean last) {
        ArrayList<String> matches = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        if (matches == null || matches.isEmpty() || matches.get(0).isEmpty()) {
            return;
        }
        JSObject data = new JSObject();
        data.put("text", matches.get(0));
        data.put("last", last);
        notifyListeners("heard", data);
    }

    private void ended(String error) {
        close();
        JSObject data = new JSObject();
        if (error != null) {
            data.put("error", error);
        }
        notifyListeners("ended", data);
    }

    /** The app does not listen from the background. */
    @Override
    protected void handleOnPause() {
        super.handleOnPause();
        if (recognizer != null) {
            recognizer.stopListening();
        }
    }

    @Override
    protected void handleOnDestroy() {
        close();
        super.handleOnDestroy();
    }

    @Override
    public void onPartialResults(Bundle partialResults) {
        heard(partialResults, false);
    }

    @Override
    public void onResults(Bundle results) {
        heard(results, true);
        ended(null);
    }

    /** The names a browser uses for the same problems. */
    @Override
    public void onError(int error) {
        switch (error) {
            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS:
                ended("not-allowed");
                break;
            case SpeechRecognizer.ERROR_NO_MATCH:
            case SpeechRecognizer.ERROR_SPEECH_TIMEOUT:
                ended("no-speech");
                break;
            case SpeechRecognizer.ERROR_AUDIO:
                ended("audio-capture");
                break;
            case SpeechRecognizer.ERROR_NETWORK:
            case SpeechRecognizer.ERROR_NETWORK_TIMEOUT:
            case SpeechRecognizer.ERROR_SERVER:
                ended("network");
                break;
            default:
                ended("failed");
        }
    }

    @Override
    public void onReadyForSpeech(Bundle params) {}

    @Override
    public void onBeginningOfSpeech() {}

    @Override
    public void onRmsChanged(float rmsdB) {}

    @Override
    public void onBufferReceived(byte[] buffer) {}

    @Override
    public void onEndOfSpeech() {}

    @Override
    public void onEvent(int eventType, Bundle params) {}
}
