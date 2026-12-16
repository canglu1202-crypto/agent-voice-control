using System;
using System.IO;
using System.Windows.Forms;
using System.Drawing;

static class Fixture
{
    internal static Form Window;
    internal static IntPtr Target;
    internal static TextBox Field;
    internal static void Open()
    {
        Window = new Form { Text = "Pi Voice  /  独立测试窗口", Width = 610, Height = 270,
            StartPosition = FormStartPosition.CenterScreen, TopMost = true };
        Field = new TextBox { Multiline = true, Dock = DockStyle.Fill, Font = new Font("Microsoft YaHei", 19) };
        Window.Controls.Add(Field);
        Window.Show();
        Target=Window.Handle;
        Field.Focus();
    }
}
