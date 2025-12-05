import { useState } from 'react'
import './App.css'

// Configurações fixas do CURL
const API_CONFIG = {
  url: 'http://localhost:3000/documents/bulk-upload',
  headers: {
    'x-organization-id': 'ab71adf5-1c53-472c-a1de-6c2a6edd3e43',
    'x-area-id': 'a8a12ee3-88ad-4733-a2dc-12b78eaa28a2',
    'Authorization': 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIwZjljZTlkZC0yZWQ2LTRhYmYtYWJlNy0wZmQyYTRiNWIzZTMiLCJlbWFpbCI6InZpbmk0NDRAZ21haWwuY29tIiwiaWF0IjoxNzY0OTQ2MDE0LCJleHAiOjE3NjUwMzI0MTR9.OzV3cpSkgRcx_hH59t7kZESERs-UiW5_tduJVqnqSrM'
  },
  folderId: '8ffed57f-f6ac-46a3-891e-58728d982fd2'
}

function App() {
  const [files, setFiles] = useState([])
  const [uploading, setUploading] = useState(false)
  const [message, setMessage] = useState('')
  const [progress, setProgress] = useState('')
  const [progressEvents, setProgressEvents] = useState([])
  const [fileProgress, setFileProgress] = useState({}) // { fileName: { status, message, progress } }
  const [rawResponses, setRawResponses] = useState([]) // Array de todas as respostas raw do backend
  const [showDebug, setShowDebug] = useState(true) // Mostrar área de debug
  const [lastProcessedDocument, setLastProcessedDocument] = useState(null) // Rastreia o último documento processado

  // Função auxiliar para encontrar o nome do arquivo correspondente
  const findMatchingFileName = (documentName, availableFileNames) => {
    if (!documentName || !availableFileNames || availableFileNames.length === 0) return null
    
    // Primeiro tenta correspondência exata
    if (availableFileNames.includes(documentName)) {
      return documentName
    }
    
    // Tenta correspondência parcial (o nome do arquivo contém o documentName ou vice-versa)
    for (const fileName of availableFileNames) {
      if (fileName.includes(documentName) || documentName.includes(fileName)) {
        return fileName
      }
    }
    
    // Tenta correspondência sem extensão
    const docNameWithoutExt = documentName.replace(/\.[^/.]+$/, '')
    for (const fileName of availableFileNames) {
      const fileNameWithoutExt = fileName.replace(/\.[^/.]+$/, '')
      if (fileNameWithoutExt === docNameWithoutExt) {
        return fileName
      }
    }
    
    return null
  }

  const handleFileChange = (e) => {
    const selectedFiles = Array.from(e.target.files)
    setFiles(selectedFiles)
    setMessage('')
    setProgress('')
    setProgressEvents([])
    setFileProgress({})
    setRawResponses([])
    
    // Inicializa o progresso de cada arquivo
    const initialProgress = {}
    selectedFiles.forEach(file => {
      initialProgress[file.name] = {
        status: 'pending',
        message: 'Aguardando upload...',
        progress: 0
      }
    })
    setFileProgress(initialProgress)
  }

  const handleUpload = async () => {
    if (files.length === 0) {
      setMessage('Por favor, selecione pelo menos um arquivo')
      return
    }

    setUploading(true)
    setMessage('')
    setProgress('Iniciando upload...')
    setProgressEvents([])
    setRawResponses([])
    setLastProcessedDocument(null)
    
    // Inicializa todos os arquivos como "enviando"
    const initialProgress = {}
    files.forEach(file => {
      initialProgress[file.name] = {
        status: 'uploading',
        message: 'Enviando...',
        progress: 0
      }
    })
    setFileProgress(initialProgress)

    try {
      const formData = new FormData()
      
      // Adiciona o folderId
      formData.append('folderId', API_CONFIG.folderId)
      
      // Adiciona todos os arquivos ao FormData
      files.forEach((file) => {
        formData.append('files', file)
      })

      // Envia para a API com SSE
      const response = await fetch(API_CONFIG.url, {
        method: 'POST',
        headers: {
          ...API_CONFIG.headers,
          // Não definir Content-Type, o browser define automaticamente com boundary
        },
        body: formData,
      })

      if (!response.ok) {
        throw new Error(`Erro HTTP: ${response.status}`)
      }

      // Lê o stream SSE
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      let currentProcessedDoc = null // Rastreia o documento atual durante o stream

      while (true) {
        const { done, value } = await reader.read()
        
        if (done) {
          break
        }

        const chunk = decoder.decode(value, { stream: true })
        buffer += chunk
        
        // Adiciona a resposta raw para debug
        setRawResponses(prev => [...prev, {
          timestamp: new Date().toLocaleTimeString(),
          data: chunk
        }])
        
        const lines = buffer.split('\n')
        buffer = lines.pop() || ''

        for (const line of lines) {
          if (line.trim() === '') continue
          
          // Adiciona linha completa aos eventos
          setProgressEvents(prev => [...prev, {
            timestamp: new Date().toLocaleTimeString(),
            raw: line
          }])
          
          if (line.startsWith('data: ')) {
            const dataStr = line.slice(6).trim()
            try {
              const data = JSON.parse(dataStr)
              
              // Tenta identificar qual arquivo está sendo processado
              // O backend retorna documentName, então verificamos isso primeiro
              const documentName = data.documentName || data.fileName || data.filename || data.name || data.file
              const backendStatus = data.status || data.state
              const message = data.message || data.progress || JSON.stringify(data)
              const progressValue = data.progress || data.percentage || 0
              
              // Verifica se há indicação de conclusão através de current/total
              const current = data.current
              const total = data.total
              const isCompletedByProgress = current && total && current === total
              
              // Se chegou no último documento, marca ele como concluído também
              if (isCompletedByProgress && documentName) {
                const availableFileNames = files.map(f => f.name)
                const matchingFileName = findMatchingFileName(documentName, availableFileNames)
                if (matchingFileName) {
                  setFileProgress(prev => ({
                    ...prev,
                    [matchingFileName]: {
                      status: 'completed',
                      message: 'Upload concluído',
                      progress: 100
                    }
                  }))
                }
              }
              
              // Se o current mudou, marca o documento anterior como concluído
              if (current && currentProcessedDoc !== null && current > currentProcessedDoc) {
                // Marca o documento anterior como concluído
                setFileProgress(prev => {
                  const updated = { ...prev }
                  const availableFileNames = files.map(f => f.name)
                  
                  // Tenta encontrar o documento anterior (pode não ser exato, mas tenta)
                  // Se temos os arquivos em ordem, podemos usar o índice
                  if (currentProcessedDoc > 0 && currentProcessedDoc <= availableFileNames.length) {
                    const previousFileName = availableFileNames[currentProcessedDoc - 1]
                    if (updated[previousFileName] && updated[previousFileName].status !== 'error') {
                      updated[previousFileName] = {
                        ...updated[previousFileName],
                        status: 'completed',
                        message: 'Upload concluído',
                        progress: 100
                      }
                    }
                  }
                  return updated
                })
              }
              
              // Atualiza o último documento processado
              if (current) {
                currentProcessedDoc = current
                setLastProcessedDocument(current)
              }
              
              // Mapeia os status do backend para os status do frontend
              let frontendStatus = 'processing'
              if (backendStatus === 'completed' || backendStatus === 'success' || backendStatus === 'done' || isCompletedByProgress) {
                frontendStatus = 'completed'
              } else if (backendStatus === 'processing') {
                frontendStatus = 'processing'
              } else if (backendStatus === 'error' || backendStatus === 'failed') {
                frontendStatus = 'error'
              } else if (backendStatus === 'uploading' || backendStatus === 'upload') {
                frontendStatus = 'uploading'
              }
              
              if (documentName) {
                // Obtém os nomes dos arquivos selecionados
                const availableFileNames = files.map(f => f.name)
                
                // Encontra o nome do arquivo correspondente (pode ser diferente do documentName)
                const matchingFileName = findMatchingFileName(documentName, availableFileNames)
                
                if (matchingFileName) {
                  // Atualiza o progresso do arquivo específico
                  setFileProgress(prev => {
                    const currentProgress = prev[matchingFileName] || { progress: 0 }
                    return {
                      ...prev,
                      [matchingFileName]: {
                        status: frontendStatus,
                        message: message,
                        progress: frontendStatus === 'completed' ? 100 : (typeof progressValue === 'number' ? progressValue : currentProgress.progress)
                      }
                    }
                  })
                } else {
                  // Se não encontrou correspondência, tenta usar o documentName diretamente
                  setFileProgress(prev => {
                    const currentProgress = prev[documentName] || { progress: 0 }
                    return {
                      ...prev,
                      [documentName]: {
                        status: frontendStatus,
                        message: message,
                        progress: frontendStatus === 'completed' ? 100 : (typeof progressValue === 'number' ? progressValue : currentProgress.progress)
                      }
                    }
                  })
                }
              }
              
              setProgress(message)
            } catch (e) {
              // Se não for JSON, usa o texto direto
              const text = dataStr
              setProgress(text)
            }
          } else if (line.trim() && !line.startsWith('event:') && !line.startsWith('id:') && !line.startsWith('retry:')) {
            // Linha de dados sem prefixo 'data:'
            setProgress(line.trim())
          }
        }
      }
      
      // Marca todos os arquivos como concluídos
      setFileProgress(prev => {
        const updated = { ...prev }
        Object.keys(updated).forEach(fileName => {
          if (updated[fileName].status !== 'error') {
            updated[fileName] = {
              ...updated[fileName],
              status: 'completed',
              message: 'Upload concluído',
              progress: 100
            }
          }
        })
        return updated
      })

      setMessage(`Sucesso! ${files.length} arquivo(s) enviado(s)`)
      setProgress('Upload concluído!')
      setFiles([])
      
      // Limpa o input
      const fileInput = document.querySelector('input[type="file"]')
      if (fileInput) {
        fileInput.value = ''
      }
    } catch (error) {
      setMessage(`Erro ao enviar arquivos: ${error.message}`)
      setProgress('')
      
      // Marca todos os arquivos como erro
      setFileProgress(prev => {
        const updated = { ...prev }
        Object.keys(updated).forEach(fileName => {
          updated[fileName] = {
            ...updated[fileName],
            status: 'error',
            message: `Erro: ${error.message}`
          }
        })
        return updated
      })
      
      // Adiciona erro às respostas raw
      setRawResponses(prev => [...prev, {
        timestamp: new Date().toLocaleTimeString(),
        data: `ERROR: ${error.message}`
      }])
    } finally {
      setUploading(false)
    }
  }

  return (
    <div className="app">
      <div className="container">
        <h1>MultiUpload de Arquivos</h1>
        
        <div className="upload-area">
          <input
            type="file"
            multiple
            onChange={handleFileChange}
            disabled={uploading}
            id="file-input"
          />
          <label htmlFor="file-input" className="file-label">
            {files.length > 0 
              ? `${files.length} arquivo(s) selecionado(s)` 
              : 'Selecione os arquivos'}
          </label>
        </div>

        {files.length > 0 && (
          <div className="files-list">
            <h3>Arquivos selecionados:</h3>
            <ul>
              {files.map((file, index) => {
                const fileProg = fileProgress[file.name] || { status: 'pending', message: '', progress: 0 }
                return (
                  <li key={index} className={`file-item file-${fileProg.status}`}>
                    <div className="file-name">{file.name} ({(file.size / 1024).toFixed(2)} KB)</div>
                    <div className="file-status">
                      {fileProg.status === 'pending' && (
                        <span className="status-badge status-pending">
                          ⏸️ Aguardando
                        </span>
                      )}
                      {fileProg.status === 'uploading' && (
                        <>
                          <span className="status-badge status-uploading">
                            ⏳ Enviando
                          </span>
                          {fileProg.progress > 0 && fileProg.progress < 100 && (
                            <span className="progress-percent">{fileProg.progress}%</span>
                          )}
                        </>
                      )}
                      {fileProg.status === 'processing' && (
                        <>
                          <span className="status-badge status-processing">
                            ⚙️ Processando
                          </span>
                          {fileProg.progress > 0 && fileProg.progress < 100 && (
                            <span className="progress-percent">{fileProg.progress}%</span>
                          )}
                        </>
                      )}
                      {fileProg.status === 'completed' && (
                        <span className="status-badge status-completed">
                          ✅ Concluído
                        </span>
                      )}
                      {fileProg.status === 'error' && (
                        <span className="status-badge status-error">
                          ❌ Erro
                        </span>
                      )}
                      {fileProg.message && (
                        <div className="file-message">{fileProg.message}</div>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
          </div>
        )}

        <button 
          onClick={handleUpload} 
          disabled={uploading || files.length === 0}
          className="upload-button"
        >
          {uploading ? 'Enviando...' : 'Enviar Arquivos'}
        </button>

        {(uploading || progressEvents.length > 0) && (
          <div className="progress-container">
            {progress && <div className="progress-text">{progress}</div>}
            
            <div className="debug-toggle">
              <button 
                onClick={() => setShowDebug(!showDebug)}
                className="toggle-button"
              >
                {showDebug ? '▼' : '▶'} Debug/Logs do Backend
              </button>
            </div>
            
            {showDebug && (
              <div className="debug-section">
                <div className="debug-tabs">
                  <div className="debug-content">
                    <h4>Respostas Raw do Backend (Tempo Real):</h4>
                    <div className="raw-responses">
                      {rawResponses.map((response, index) => (
                        <div key={index} className="raw-response-item">
                          <span className="response-timestamp">[{response.timestamp}]</span>
                          <span className="response-data">{response.data}</span>
                        </div>
                      ))}
                      {rawResponses.length === 0 && (
                        <div className="no-data">Aguardando respostas do servidor...</div>
                      )}
                    </div>
                  </div>
                  
                  <div className="debug-content">
                    <h4>Eventos SSE Processados:</h4>
                    <div className="events-list">
                      {progressEvents.map((event, index) => (
                        <div key={index} className="event-item">
                          <span className="event-timestamp">[{event.timestamp}]</span>
                          <span className="event-raw">{event.raw}</span>
                        </div>
                      ))}
                      {progressEvents.length === 0 && (
                        <div className="no-data">Nenhum evento recebido ainda...</div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {message && (
          <div className={`message ${message.includes('Erro') ? 'error' : 'success'}`}>
            {message}
          </div>
        )}
      </div>
    </div>
  )
}

export default App


