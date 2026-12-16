using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

// WinMM writes into a short ring of buffers. Only the UI thread owns the device,
// including cancellation. No microphone handle exists when listening is paused.
sealed class Microphone : IDisposable
{
    [StructLayout(LayoutKind.Sequential, Pack=2)]
    struct Format {
        public ushort tag, channels;
        public uint rate, bytes;
        public ushort align, bits, extra;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct Header {
        public IntPtr data;
        public uint size, recorded;
        public IntPtr user;
        public uint flags, loops;
        public IntPtr next, reserved;
    }
    [DllImport("winmm.dll")] internal static extern uint waveInGetNumDevs();
    [DllImport("winmm.dll")] static extern uint waveInOpen(out IntPtr device, uint id, ref Format format, IntPtr cb, IntPtr instance, uint flags);
    [DllImport("winmm.dll")] static extern uint waveInPrepareHeader(IntPtr d, IntPtr h, int size);
    [DllImport("winmm.dll")] static extern uint waveInUnprepareHeader(IntPtr d, IntPtr h, int size);
    [DllImport("winmm.dll")] static extern uint waveInAddBuffer(IntPtr d, IntPtr h, int size);
    [DllImport("winmm.dll")] static extern uint waveInStart(IntPtr d);
    [DllImport("winmm.dll")] static extern uint waveInReset(IntPtr d);
    [DllImport("winmm.dll")] static extern uint waveInClose(IntPtr d);

    const int Block = 1280; // 40 ms at 16 kHz mono
    static readonly int HeaderSize = Marshal.SizeOf(typeof(Header));
    readonly List<IntPtr> headers = new List<IntPtr>();
    readonly byte[] samples = new byte[Block];
    IntPtr device;
    int current;
    internal static bool CanRecord() {
        IntPtr unused;
        var f = new Format {tag=1, channels=1, rate=16000, bytes=32000, align=2, bits=16};
        // WAVE_FORMAT_QUERY checks the default input format without opening a recording session.
        return waveInGetNumDevs()>0 && waveInOpen(out unused, UInt32.MaxValue, ref f, IntPtr.Zero, IntPtr.Zero, 1)==0;
    }
    static void Check(uint result) {
        if (result != 0) throw new Exception("无法录音，请检查默认麦克风和桌面应用权限 (" + result + ")。");
    }
    internal Microphone() {
        try {
            var format = new Format {tag=1, channels=1, rate=16000, bytes=32000, align=2, bits=16};
            Check(waveInOpen(out device, UInt32.MaxValue, ref format, IntPtr.Zero, IntPtr.Zero, 0));
            for (int n=0; n<10; n++) {
                IntPtr addr = Marshal.AllocHGlobal(HeaderSize+Block);
                headers.Add(addr);
                Marshal.StructureToPtr(new Header {data=IntPtr.Add(addr,HeaderSize),size=Block}, addr, false);
                Check(waveInPrepareHeader(device,addr,HeaderSize));
                Check(waveInAddBuffer(device,addr,HeaderSize));
            }
            Check(waveInStart(device));
        } catch { Dispose(); throw; }
    }

    internal void Pump(Action<byte[],int> onFrame) {
        for (int n=0;n<headers.Count;n++) {
            IntPtr addr = headers[current];
            var h = (Header)Marshal.PtrToStructure(addr, typeof(Header));
            if ((h.flags & 1)==0) break;
            int bytes = (int)Math.Min(h.recorded,Block);
            Marshal.Copy(h.data,samples,0,bytes);
            if(bytes>0) onFrame(samples, bytes);
            Check(waveInAddBuffer(device,addr,HeaderSize));
            current=(current+1)%headers.Count;
        }
    }
    public void Dispose() {
        if (device!=IntPtr.Zero) {
            waveInReset(device);
            foreach (IntPtr addr in headers) {
                waveInUnprepareHeader(device,addr,HeaderSize);
                Marshal.FreeHGlobal(addr);
            }
            waveInClose(device);
            device=IntPtr.Zero;
        }

    }
}
