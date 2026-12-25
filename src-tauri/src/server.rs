//! Starts the Python inference server with the app and stops it on exit.

use std::{
    fs::{self, File},
    io::{Read, Write},
    net::{SocketAddr, TcpListener, TcpStream},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::Mutex,
    thread::sleep,
    time::{Duration, Instant},
};

use tauri::{AppHandle, Manager};

const DEFAULT_PORT: u16 = 5600;
const START_TIMEOUT: Duration = Duration::from_secs(40);

struct Running {
    child: Child,
    port: u16,
}

#[derive(Default)]
pub struct ServerProcess(Mutex<Option<Running>>);

#[derive(PartialEq)]
enum PortState {
    Free,
    Eir,
    OtherProgram,
}

fn port_state(port: u16) -> PortState {
    let address = SocketAddr::from(([127, 0, 0, 1], port));
    let Ok(mut stream) = TcpStream::connect_timeout(&address, Duration::from_millis(400)) else {
        return PortState::Free;
    };
    let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
    let request = format!("GET /api/health HTTP/1.0\r\nHost: 127.0.0.1:{port}\r\n\r\n");
    let mut reply = String::new();
    if stream.write_all(request.as_bytes()).is_ok() {
        let _ = stream.read_to_string(&mut reply);
    }
    if reply.contains("200 OK") && reply.contains("\"chat\"") {
        PortState::Eir
    } else {
        PortState::OtherProgram
    }
}

/// Every way to run the server, best first: the packaged executable, the project venv, then Python on PATH.
fn launch_commands(app: &AppHandle) -> Vec<Command> {
    let mut commands = Vec::new();
    if let (Ok(resources), Ok(home)) = (app.path().resource_dir(), app.path().app_data_dir()) {
        let packaged = resources.join("server").join(format!("eir-server{}", std::env::consts::EXE_SUFFIX));
        if packaged.exists() {
            let mut command = Command::new(packaged);
            command.env("EIR_HOME", home);
            commands.push(command);
        }
    }
    if cfg!(debug_assertions) {
        let source = Path::new(env!("CARGO_MANIFEST_DIR")).with_file_name("server");
        let interpreters = [
            source.join(".venv/Scripts/python.exe"),
            source.join(".venv/bin/python"),
            PathBuf::from("python"),
            PathBuf::from("python3"),
        ];
        for interpreter in interpreters {
            if interpreter.is_absolute() && !interpreter.exists() {
                continue;
            }
            let mut command = Command::new(interpreter);
            command.arg(source.join("app.py")).current_dir(&source);
            commands.push(command);
        }
    }
    commands
}

fn hide_console(command: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    #[cfg(not(windows))]
    let _ = command;
}

fn last_line(path: &Path) -> String {
    fs::read_to_string(path)
        .ok()
        .and_then(|log| log.lines().rev().find(|line| !line.trim().is_empty()).map(str::to_owned))
        .unwrap_or_else(|| "it stopped without an error message".into())
}

/// The usual port when nothing else holds it, otherwise any free one.
fn free_port() -> Result<u16, String> {
    TcpListener::bind(("127.0.0.1", DEFAULT_PORT))
        .or_else(|_| TcpListener::bind(("127.0.0.1", 0)))
        .and_then(|listener| listener.local_addr())
        .map(|address| address.port())
        .map_err(|error| error.to_string())
}

fn launch(app: &AppHandle) -> Result<u16, String> {
    let state = app.state::<ServerProcess>();
    let mut running = state.0.lock().map_err(|error| error.to_string())?;

    if let Some(server) = running.as_mut() {
        if matches!(server.child.try_wait(), Ok(None)) {
            return Ok(server.port);
        }
    }
    let port = match port_state(DEFAULT_PORT) {
        PortState::Eir => return Ok(DEFAULT_PORT),
        PortState::Free => DEFAULT_PORT,
        PortState::OtherProgram => free_port()?,
    };

    let log_dir = app.path().app_log_dir().map_err(|error| error.to_string())?;
    fs::create_dir_all(&log_dir).map_err(|error| error.to_string())?;
    let log_path = log_dir.join("server.log");

    let mut failure = "No Python installation was found to run it.".to_string();
    for mut command in launch_commands(app) {
        let log = File::create(&log_path).map_err(|error| error.to_string())?;
        command.env("EIR_PORT", port.to_string());
        command.stdin(Stdio::null()).stdout(Stdio::null()).stderr(log);
        hide_console(&mut command);
        let Ok(mut child) = command.spawn() else { continue };

        let started = Instant::now();
        loop {
            if port_state(port) == PortState::Eir {
                *running = Some(Running { child, port });
                return Ok(port);
            }
            if let Ok(Some(_)) = child.try_wait() {
                failure = format!("The server could not start: {}", last_line(&log_path));
                break;
            }
            if started.elapsed() > START_TIMEOUT {
                let _ = child.kill();
                failure = format!("The server did not answer within {} seconds.", START_TIMEOUT.as_secs());
                break;
            }
            sleep(Duration::from_millis(250));
        }
    }
    Err(failure)
}

#[tauri::command]
pub async fn start_server(app: AppHandle) -> Result<u16, String> {
    tauri::async_runtime::spawn_blocking(move || launch(&app))
        .await
        .map_err(|error| error.to_string())?
}

pub fn stop(app: &AppHandle) {
    if let Ok(mut running) = app.state::<ServerProcess>().0.lock() {
        if let Some(mut server) = running.take() {
            let _ = server.child.kill();
            let _ = server.child.wait();
        }
    }
}
