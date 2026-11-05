// チュートリアルの終わりの音量・視点の速さを、すぐ後の本番（MainScene）へ引き継ぐ（README 1.4・2.4）
// 保存はしない。TutorialSceneの開始で消すので、前の参加者・前の回の値は残らない
public static class SettingsCarryOver
{
    private static bool hasValue;
    private static float bgmVolume;
    private static float seVolume;
    private static float sensitivity;

    // チュートリアルを終えてMainSceneへ移る直前に、今の値を入れる
    public static void Store()
    {
        var volume = AudioVolumeSettings.Instance;
        var look = LookSensitivitySettings.Instance;
        if (volume == null || look == null)
            return;

        bgmVolume = volume.BGMVolume;
        seVolume = volume.SEVolume;
        sensitivity = look.Sensitivity;
        hasValue = true;
    }

    // MainSceneの開始で、値があれば反映してから消す
    public static void ApplyAndClear()
    {
        if (hasValue)
        {
            if (AudioVolumeSettings.Instance != null)
            {
                AudioVolumeSettings.Instance.SetVolume(VolumeType.BGM, bgmVolume);
                AudioVolumeSettings.Instance.SetVolume(VolumeType.SE, seVolume);
            }

            if (LookSensitivitySettings.Instance != null)
                LookSensitivitySettings.Instance.SetSensitivity(sensitivity);
        }

        Clear();
    }

    public static void Clear()
    {
        hasValue = false;
    }
}
