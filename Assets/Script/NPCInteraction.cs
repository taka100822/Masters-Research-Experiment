using UnityEngine;
using UnityEngine.UI;
using TMPro;
using UnityEngine.Serialization;

public class NPCInteraction : MonoBehaviour
{
    [SerializeField] private GameObject bubbleUI;

    [Tooltip("頭上に常に表示する名前（README 3.5）")]
    [SerializeField] private TMP_Text nameLabel;

    [Tooltip("クエスト版の依頼人の吹き出しと名前の色。今は依頼人がいないので使わない（README 3.5）")]
    [FormerlySerializedAs("clientBubbleColor")]
    [SerializeField] private Color clientColor = new Color(1f, 0.82f, 0.2f, 1f);

    [Header("プレイヤーの方を向く（README 5.2）")]
    [Tooltip("この半径（m）以内にプレイヤーが入ったら、プレイヤーの方を向く")]
    [SerializeField] private float lookRadius = 5f;

    [Tooltip("一度向いたら、この半径（m）より離れるまでは向き続ける（境目で向きが行ったり来たりしないように）")]
    [SerializeField] private float releaseRadius = 5.5f;

    [Tooltip("向き終わるまでのおおよその時間（秒）。じわっと回り始めて、ゆっくり止まる")]
    [SerializeField] private float turnSmoothTime = 0.25f;

    [Tooltip("回る速さの上限（度/秒）。離れて元の向きに戻るときも同じ")]
    [SerializeField] private float turnSpeed = 300f;

    private Image bubbleImage;
    private Color defaultBubbleColor;

    private Transform player;
    private float homeYaw;
    private float yawVelocity;
    private bool lookingAtPlayer;

    public Color ClientColor => clientColor;

    private void Start()
    {
        homeYaw = transform.eulerAngles.y;

        player = FindPlayer();

        var npc = GetComponent<NPCDialogue>();
        if (nameLabel != null && npc != null)
        {
            nameLabel.text = npc.DisplayName;

            if (IsQuestClient())
                nameLabel.color = clientColor;
        }

        if (bubbleUI != null)
        {
            bubbleImage = bubbleUI.GetComponent<Image>();
            if (bubbleImage != null)
                defaultBubbleColor = bubbleImage.color;

            bubbleUI.SetActive(false);
        }
    }

    // MainScene では空の親 Player と歩くキャラ PlayerArmature の両方に Player タグが付いている。
    // FindWithTag はどちらを返すか決まっておらず、ビルドでは動かない親が返ることがあるので、
    // CharacterController を持つ方（実際に歩くキャラ）を選ぶ
    private static Transform FindPlayer()
    {
        GameObject fallback = null;
        foreach (var candidate in GameObject.FindGameObjectsWithTag("Player"))
        {
            if (candidate.GetComponent<CharacterController>() != null)
                return candidate.transform;

            if (fallback == null)
                fallback = candidate;
        }

        return fallback != null ? fallback.transform : null;
    }

    // 近くにいる間はプレイヤーの方へ、離れたら元の向きへ、水平方向だけ回す
    private void Update()
    {
        if (player == null)
            return;

        Vector3 toPlayer = player.position - transform.position;
        toPlayer.y = 0f;

        float sqrDistance = toPlayer.sqrMagnitude;
        float radius = lookingAtPlayer ? releaseRadius : lookRadius;
        lookingAtPlayer = sqrDistance <= radius * radius && sqrDistance > 0.0001f;

        float targetYaw = lookingAtPlayer
            ? Mathf.Atan2(toPlayer.x, toPlayer.z) * Mathf.Rad2Deg
            : homeYaw;

        // 一定の速さで回すと回り始めが急に見えるので、加減速を付ける
        Vector3 euler = transform.eulerAngles;
        euler.y = Mathf.SmoothDampAngle(euler.y, targetYaw, ref yawVelocity, turnSmoothTime, turnSpeed);
        transform.eulerAngles = euler;
    }

    public void SetBubbleVisible(bool visible)
    {
        if (bubbleUI != null)
        {
            if (visible)
                ApplyBubbleColor();

            bubbleUI.SetActive(visible);
        }
    }

    // 表示する時点で判定する（QuestManagerのクエスト読み込み後であることを保証するため）
    private void ApplyBubbleColor()
    {
        if (bubbleImage == null)
            return;

        bubbleImage.color = IsQuestClient() ? clientColor : defaultBubbleColor;
    }

    public bool IsQuestClient()
    {
        var quest = QuestManager.Instance != null ? QuestManager.Instance.Quest : null;
        var npc = GetComponent<NPCDialogue>();

        return quest != null && npc != null && quest.clientNpcId == npc.npcId;
    }

    private void OnTriggerEnter(Collider other)
    {
        if (other.CompareTag("Player"))
        {
            SetBubbleVisible(true);

            FindAnyObjectByType<DialogueManager>()
                .SetCurrentNPC(GetComponent<NPCDialogue>());
        }
    }

    private void OnTriggerExit(Collider other)
    {
        if (other.CompareTag("Player"))
        {
            SetBubbleVisible(false);

            FindAnyObjectByType<DialogueManager>()
                .SetCurrentNPC(null);
        }
    }
}
