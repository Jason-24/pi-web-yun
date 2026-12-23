using System;
using System.Drawing;
using System.IO;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace PiYun
{
    /// A single persistent web session. The tray owns its lifetime so hiding
    /// and reopening the window keeps drafts, scroll position and terminals.
    sealed class DesktopWindow : Form
    {
        Uri home;
        readonly Action<string> openBrowser;
        readonly Action<string> log;
        readonly WebView2 view;
        readonly Label loading;
        Task initialization;
        FormWindowState lastState;

        public DesktopWindow(Uri home, Icon icon, Action<string> openBrowser, Action<string> log)
        {
            this.home = home;
            this.openBrowser = openBrowser;
            this.log = log;
            Text = TrayApp.AppName;
            Icon = icon;
            StartPosition = FormStartPosition.CenterScreen;
            MinimumSize = new Size(480, 360);
            var area = Screen.FromPoint(Cursor.Position).WorkingArea;
            Size = new Size(Math.Min(1360, area.Width * 9 / 10), Math.Min(920, area.Height * 9 / 10));

            loading = new Label
            {
                Dock = DockStyle.Fill,
                BackColor = SystemColors.Window,
                ForeColor = SystemColors.WindowText,
                TextAlign = ContentAlignment.MiddleCenter,
                Font = SystemFonts.MessageBoxFont,
                Text = L.T("window.starting"),
            };
            view = new WebView2
            {
                Dock = DockStyle.Fill,
                CreationProperties = new CoreWebView2CreationProperties
                {
                    UserDataFolder = Path.Combine(Settings.DataDir, "WebView2"),
                },
            };
            Controls.Add(loading);
            Controls.Add(view);
        }

        public Task InitializeAsync()
        {
            loading.Visible = true;
            loading.BringToFront();
            return initialization ?? (initialization = InitializeCoreAsync());
        }

        async Task InitializeCoreAsync()
        {
            await view.EnsureCoreWebView2Async();
            if (IsDisposed) return;
            var core = view.CoreWebView2;
            core.Settings.AreHostObjectsAllowed = false;
            core.Settings.IsWebMessageEnabled = false;
            core.LaunchingExternalUriScheme += (s, e) => e.Cancel = true;
            core.NavigationStarting += (s, e) =>
            {
                if (IsLocalPage(e.Uri)) return;
                e.Cancel = true;
                if (e.IsUserInitiated) openBrowser(e.Uri);
            };
            core.NewWindowRequested += (s, e) =>
            {
                e.Handled = true;
                // OAuth opens asynchronously from the app. Embedded previews
                // need a user gesture before they can open a browser tab.
                if (e.IsUserInitiated || FromApp(core, e)) openBrowser(e.Uri);
            };
            core.NavigationCompleted += (s, e) =>
            {
                if (IsDisposed || e.WebErrorStatus == CoreWebView2WebErrorStatus.OperationCanceled) return;
                if (e.IsSuccess && IsLocalPage(core.Source))
                    log("[PI-YUN] WebView2 ready");
                else
                    log("[PI-YUN] WebView2 navigation failed: " + e.WebErrorStatus);
                loading.Visible = false;
                if (ContainsFocus || ActiveForm == this) view.Focus();
            };
        }

        bool IsLocalPage(string url)
        {
            Uri target;
            return Uri.TryCreate(url, UriKind.Absolute, out target) && target.Scheme == home.Scheme
                && target.Host == home.Host && target.Port == home.Port && target.UserInfo.Length == 0;
        }

        bool FromApp(CoreWebView2 core, CoreWebView2NewWindowRequestedEventArgs request)
        {
            try
            {
                var frame = request.OriginalSourceFrameInfo;
                return frame != null && frame.FrameId != 0 && frame.FrameId == core.FrameId && IsLocalPage(frame.Source);
            }
            catch (NotImplementedException) { return false; } // Older runtimes still allow clicks.
        }

        public void Navigate(Uri address)
        {
            home = address;
            var core = view.CoreWebView2;
            if (IsLocalPage(core.Source)) core.Reload();
            else core.Navigate(home.AbsoluteUri);
        }

        public void Restore()
        {
            // A caller can request SW_HIDE on startup. WinForms then considers
            // the form shown even though Windows hid the first ShowWindow.
            if (!Native.IsWindowVisible(Handle))
            {
                Hide();
                Show();
            }
            if (WindowState == FormWindowState.Minimized) WindowState = lastState;
            Activate();
            view.Focus();
        }

        protected override void OnResize(EventArgs e)
        {
            base.OnResize(e);
            if (WindowState != FormWindowState.Minimized) lastState = WindowState;
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            // A title-bar close comes through SC_CLOSE. WinForms classifies
            // a direct WM_CLOSE (e.g. CloseMainWindow) as TaskManagerClosing.
            if (e.CloseReason == CloseReason.UserClosing || e.CloseReason == CloseReason.TaskManagerClosing)
            {
                e.Cancel = true;
                Hide();
            }
            base.OnFormClosing(e);
        }
    }
}
