import gradio as gr

from agent.loop import AgentLoop
from agent.registry import registry
from agent.planner import RuleBasedPlanner


def run_investigation(objective, max_steps, inject_failure):
    import agent.tools as tools

    tools.FAIL_METRICS_ONCE = inject_failure

    model = RuleBasedPlanner()

    agent = AgentLoop(
        model=model,
        registry=registry,
        max_steps=int(max_steps),
    )

    result = agent.run(objective)

    trace = [event.model_dump() for event in result["trace"]]
    evidence = [item.model_dump() for item in result["evidence"]]

    return result["answer"], result["stop_reason"], trace, evidence


with gr.Blocks(title="Caygnus Incident Investigator") as demo:
    gr.Markdown(
        """
        # 🔎 Caygnus Incident Investigator

        An observable AI agent that investigates incidents
        using synthetic operational data.
        """
    )

    objective = gr.Textbox(
        label="Investigation Objective",
        value=(
            "Investigate why checkout-api is failing "
            "and determine whether the latest deployment is related."
        ),
        lines=3,
    )

    max_steps = gr.Slider(
        minimum=1,
        maximum=8,
        value=5,
        step=1,
        label="Maximum execution steps",
    )

    inject_failure = gr.Checkbox(
        label="Inject metrics tool failure",
        value=False,
    )

    run_button = gr.Button("🚀 Run Investigation")

    final_answer = gr.Markdown(label="Final Investigation")

    stop_reason = gr.Textbox(label="Stop reason", interactive=False)

    trace = gr.JSON(label="Execution Trace")

    evidence = gr.JSON(label="Collected Evidence")

    run_button.click(
        fn=run_investigation,
        inputs=[
            objective,
            max_steps,
            inject_failure,
        ],
        outputs=[
            final_answer,
            stop_reason,
            trace,
            evidence,
        ],
    )


if __name__ == "__main__":
    demo.launch()
