use gpui_kit::prelude::*;
use gpui_kit::{
    div, px, rgb, size, App, Bounds, Context, ElementId, SharedString, TestSupportExt, Window,
    WindowBounds, WindowOptions,
};

const AUBERGINE_BG: u32 = 0x2c001e;
const RADIANCE_SURFACE: u32 = 0xf2f1f0;
const RADIANCE_RAISED: u32 = 0xffffff;
const RADIANCE_BORDER: u32 = 0xd4d0c8;
const UBUNTU_ORANGE: u32 = 0xdd4814;
const INK_PRIMARY: u32 = 0x2c2c2c;
const INK_MUTED: u32 = 0x5e5c58;

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct LaunchArgs {
    pub db_path: Option<String>,
    pub smoke_route: String,
}

impl LaunchArgs {
    pub fn parse<I, S>(args: I) -> Self
    where
        I: IntoIterator<Item = S>,
        S: AsRef<str>,
    {
        let mut parsed = Self {
            db_path: None,
            smoke_route: "/".to_string(),
        };
        let mut iter = args.into_iter();
        while let Some(arg) = iter.next() {
            match arg.as_ref() {
                "--db" => {
                    if let Some(val) = iter.next() {
                        parsed.db_path = Some(val.as_ref().to_string());
                    }
                }
                "--smoke-route" => {
                    if let Some(val) = iter.next() {
                        parsed.smoke_route = val.as_ref().to_string();
                    }
                }
                _ => {}
            }
        }
        parsed
    }
}

struct BootView {
    args: LaunchArgs,
}

impl BootView {
    fn new(args: LaunchArgs) -> Self {
        Self { args }
    }
}

impl Render for BootView {
    fn render(&mut self, _window: &mut Window, _cx: &mut Context<Self>) -> impl IntoElement {
        let route_label: SharedString = format!("Route: {}", self.args.smoke_route).into();
        let db_label: SharedString = match &self.args.db_path {
            Some(path) => format!("DB: {path}").into(),
            None => "DB: default".into(),
        };

        div()
            .id(ElementId::Name("ccna-root".into()))
            .size_full()
            .bg(rgb(AUBERGINE_BG))
            .p(px(12.0))
            .flex()
            .flex_col()
            .child(
                div()
                    .id(ElementId::Name("ccna-window".into()))
                    .flex_1()
                    .bg(rgb(RADIANCE_SURFACE))
                    .border_1()
                    .border_color(rgb(RADIANCE_BORDER))
                    .rounded(px(6.0))
                    .flex()
                    .flex_col()
                    .overflow_hidden()
                    .child(
                        div()
                            .h(px(36.0))
                            .px(px(14.0))
                            .bg(rgb(0xe8e6e1))
                            .border_b_1()
                            .border_color(rgb(RADIANCE_BORDER))
                            .flex()
                            .items_center()
                            .justify_between()
                            .child(
                                div()
                                    .text_sm()
                                    .font_weight(gpui_kit::FontWeight::SEMIBOLD)
                                    .text_color(rgb(INK_PRIMARY))
                                    .child("CCNA Mentor Native"),
                            )
                            .child(
                                div()
                                    .px(px(8.0))
                                    .py(px(2.0))
                                    .rounded(px(4.0))
                                    .bg(rgb(UBUNTU_ORANGE))
                                    .text_xs()
                                    .text_color(rgb(0xffffff))
                                    .child("PR-00 GPUI Boot"),
                            ),
                    )
                    .child(
                        div()
                            .flex_1()
                            .p(px(24.0))
                            .flex()
                            .items_center()
                            .justify_center()
                            .child(
                                div()
                                    .id(ElementId::Name("ccna-boot-card".into()))
                                    .w(px(520.0))
                                    .p(px(24.0))
                                    .bg(rgb(RADIANCE_RAISED))
                                    .border_1()
                                    .border_color(rgb(RADIANCE_BORDER))
                                    .rounded(px(8.0))
                                    .flex()
                                    .flex_col()
                                    .gap(px(10.0))
                                    .child(
                                        div()
                                            .text_xl()
                                            .font_weight(gpui_kit::FontWeight::BOLD)
                                            .text_color(rgb(UBUNTU_ORANGE))
                                            .child("CCNA Mentor Native"),
                                    )
                                    .child(
                                        div()
                                            .text_sm()
                                            .text_color(rgb(INK_PRIMARY))
                                            .child("Pure Rust + GPUI desktop runtime active (Windows DX11 / Linux Vulkan)."),
                                    )
                                    .child(
                                        div()
                                            .text_xs()
                                            .text_color(rgb(INK_MUTED))
                                            .child(route_label),
                                    )
                                    .child(
                                        div()
                                            .text_xs()
                                            .text_color(rgb(INK_MUTED))
                                            .child(db_label),
                                    )
                                    .test_support()
                                    .aria_label("CCNA Mentor Native"),
                            ),
                    ),
            )
    }
}

fn main() {
    let args = LaunchArgs::parse(std::env::args().skip(1));
    gpui_kit::application()
        .with_assets(gpui_kit::assets::Assets)
        .run(move |cx: &mut App| {
            gpui_kit::init(cx);
            let bounds = Bounds::centered(None, size(px(1200.0), px(780.0)), cx);
            let options = WindowOptions {
                window_bounds: Some(WindowBounds::Windowed(bounds)),
                ..WindowOptions::default()
            };
            let args_for_window = args.clone();
            gpui_kit::open_window(options, cx, move |_, cx| {
                cx.new(|_| BootView::new(args_for_window))
            })
            .detach_and_log_err(cx);
        });
}

#[cfg(test)]
mod tests {
    use super::*;
    use gpui_kit::test::TestWindowExt;
    use gpui_kit::TestAppContext;

    #[test]
    fn parses_cli_flags() {
        let parsed = LaunchArgs::parse(["--db", "tmp/test.sqlite", "--smoke-route", "/labs"]);
        assert_eq!(parsed.db_path.as_deref(), Some("tmp/test.sqlite"));
        assert_eq!(parsed.smoke_route, "/labs");
    }

    #[gpui_kit::test]
    fn mounts_boot_window(cx: &mut TestAppContext) {
        let handle = cx.add_window(|_window, _cx| {
            BootView::new(LaunchArgs {
                db_path: Some("tmp/test.sqlite".into()),
                smoke_route: "/".into(),
            })
        });
        cx.update_window(handle.into(), |_, window, cx| {
            window.render_frame(cx);
            let card = window.find("ccna-boot-card");
            assert!(card.visible());
            assert!(card.bounds().size.width >= px(500.0));
        })
        .unwrap();
    }
}
