# Servidor local da Barbearia Seu João.
# Serve o site e guarda os cadastros em banco-de-dados/usuarios.json,
# para que os dados sobrevivam ao fechamento do navegador.
$ErrorActionPreference = 'Stop'

$raiz = $PSScriptRoot
$porta = 8080
$arquivoBanco = Join-Path $raiz 'banco-de-dados\usuarios.json'

$listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $porta)
$listener.Start()
Write-Host "Barbearia Seu João: http://localhost:$porta"

function Enviar-Resposta($stream, [int]$status, [string]$tipo, [byte[]]$corpo) {
    $textoStatus = switch ($status) {
        200 { 'OK' }
        404 { 'Not Found' }
        405 { 'Method Not Allowed' }
        default { 'OK' }
    }
    $cabecalho = "HTTP/1.1 $status $textoStatus`r`n" +
                 "Content-Type: $tipo`r`n" +
                 "Content-Length: $($corpo.Length)`r`n" +
                 "Access-Control-Allow-Origin: *`r`n" +
                 "Access-Control-Allow-Methods: GET, POST, OPTIONS`r`n" +
                 "Access-Control-Allow-Headers: Content-Type`r`n" +
                 "Cache-Control: no-store`r`n" +
                 "X-Bsj: v4`r`n" +
                 "Connection: close`r`n`r`n"
    $bytes = [Text.Encoding]::ASCII.GetBytes($cabecalho)
    $stream.Write($bytes, 0, $bytes.Length)
    if ($corpo.Length -gt 0) { $stream.Write($corpo, 0, $corpo.Length) }
    $stream.Flush()
}

function Bytes-Utf8([string]$texto) {
    return [Text.Encoding]::UTF8.GetBytes($texto)
}

function Ler-Corpo($leitor, $cabecalhos) {
    $tamanho = 0
    if ($cabecalhos.ContainsKey('content-length')) {
        $tamanho = [int]$cabecalhos['content-length']
    }
    if ($tamanho -le 0) { return '' }
    $buffer = New-Object char[] $tamanho
    $lidos = $leitor.Read($buffer, 0, $tamanho)
    return [string]::new($buffer, 0, $lidos)
}

function Carregar-Usuarios {
    $itens = @()
    if (Test-Path $arquivoBanco) {
        try {
            $conteudo = Get-Content -Raw -Encoding UTF8 $arquivoBanco
            if ($conteudo) {
                $parsed = $conteudo | ConvertFrom-Json
                # O ConvertFrom-Json do PowerShell 5.1 devolve um Object[] que precisa
                # ser percorrido para virar uma lista de registros de verdade.
                foreach ($item in $parsed) { $itens += $item }
            }
        } catch {
            $itens = @()
        }
    }
    # Descarta qualquer registro inválido (sem e-mail) que tenha entrado no arquivo.
    return @($itens | Where-Object { $_ -and ($_.PSObject.Properties.Name -contains 'email') })
}

function Escrever-Usuarios($lista) {
    $itens = @($lista | Where-Object { $_ -and ($_.PSObject.Properties.Name -contains 'email') })
    if ($itens.Count -eq 0) {
        $json = '[]'
    } else {
        $json = ConvertTo-Json -InputObject $itens -Depth 8 -Compress
    }
    [IO.File]::WriteAllText($arquivoBanco, $json, [Text.UTF8Encoding]::new($false))
}

while ($true) {
    $cliente = $null
    try {
        $cliente = $listener.AcceptTcpClient()
        $cliente.ReceiveTimeout = 5000
        $cliente.SendTimeout = 5000
        $stream = $cliente.GetStream()
        $leitor = New-Object IO.StreamReader($stream, [Text.Encoding]::UTF8, $true)

        $linha = $leitor.ReadLine()
        if (-not $linha) { continue }
        $partes = $linha.Split(' ')
        $metodo = $partes[0]
        $caminhoCompleto = $partes[1]
        $caminho = [Uri]::UnescapeDataString($caminhoCompleto.Split('?')[0])

        $cabecalhos = @{}
        while (($h = $leitor.ReadLine()) -ne $null -and $h -ne '') {
            $i = $h.IndexOf(':')
            if ($i -gt 0) {
                $cabecalhos[$h.Substring(0, $i).Trim().ToLower()] = $h.Substring($i + 1).Trim()
            }
        }

        if ($caminho -eq '/api/usuarios') {
            if ($metodo -eq 'OPTIONS') {
                Enviar-Resposta $stream 200 'text/plain' (Bytes-Utf8 '')
            } elseif ($metodo -eq 'GET') {
                $itens = @(Carregar-Usuarios)
                $json = if ($itens.Count -eq 0) { '[]' } else { ConvertTo-Json -InputObject $itens -Depth 8 -Compress }
                Enviar-Resposta $stream 200 'application/json; charset=utf-8' (Bytes-Utf8 $json)
            } elseif ($metodo -eq 'POST') {
                $corpo = Ler-Corpo $leitor $cabecalhos
                $novo = $corpo | ConvertFrom-Json
                $lista = @(Carregar-Usuarios | Where-Object { $_.email -ne $novo.email })
                $lista += $novo
                Escrever-Usuarios $lista
                Enviar-Resposta $stream 200 'application/json; charset=utf-8' (Bytes-Utf8 '{"ok":true}')
            } else {
                Enviar-Resposta $stream 405 'text/plain' (Bytes-Utf8 'Metodo nao permitido')
            }
            continue
        }

        if ($metodo -eq 'GET') {
            if ($caminho -eq '/') { $caminho = '/index.html' }
            $arquivo = [IO.Path]::GetFullPath((Join-Path $raiz $caminho.TrimStart('/')))
            if (-not $arquivo.StartsWith($raiz, [StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path $arquivo -PathType Leaf)) {
                Enviar-Resposta $stream 404 'text/plain' (Bytes-Utf8 'Arquivo nao encontrado')
                continue
            }
            $extensao = [IO.Path]::GetExtension($arquivo).ToLower()
            $tipo = switch ($extensao) {
                '.html' { 'text/html; charset=utf-8' }
                '.css'  { 'text/css; charset=utf-8' }
                '.js'   { 'application/javascript; charset=utf-8' }
                '.json' { 'application/json; charset=utf-8' }
                '.jpg'  { 'image/jpeg' }
                '.png'  { 'image/png' }
                default { 'application/octet-stream' }
            }
            $bytes = [IO.File]::ReadAllBytes($arquivo)
            Enviar-Resposta $stream 200 $tipo $bytes
        } else {
            Enviar-Resposta $stream 405 'text/plain' (Bytes-Utf8 'Metodo nao permitido')
        }
    } catch {
        # conexão interrompida: apenas aguarda o próximo cliente
    } finally {
        if ($cliente) { $cliente.Close() }
    }
}
