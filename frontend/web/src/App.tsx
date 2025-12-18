import { ConnectButton } from '@rainbow-me/rainbowkit';
import '@rainbow-me/rainbowkit/styles.css';
import React, { useEffect, useState } from "react";
import { getContractReadOnly, getContractWithSigner } from "./components/useContract";
import "./App.css";
import { useAccount } from 'wagmi';
import { useFhevm, useEncrypt, useDecrypt } from '../fhevm-sdk/src';

interface TalentData {
  id: string;
  name: string;
  description: string;
  encryptedScore: string;
  publicValue1: number;
  publicValue2: number;
  timestamp: number;
  creator: string;
  isVerified: boolean;
  decryptedScore?: number;
  verifiedScore?: number;
}

const App: React.FC = () => {
  const { address, isConnected } = useAccount();
  const [loading, setLoading] = useState(true);
  const [talentData, setTalentData] = useState<TalentData[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creatingData, setCreatingData] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{ visible: boolean; status: "pending" | "success" | "error"; message: string; }>({ 
    visible: false, 
    status: "pending", 
    message: "" 
  });
  const [newData, setNewData] = useState({ name: "", description: "", score: "" });
  const [selectedData, setSelectedData] = useState<TalentData | null>(null);
  const [decryptedValue, setDecryptedValue] = useState<number | null>(null);
  const [isDecrypting, setIsDecrypting] = useState(false);
  const [contractAddress, setContractAddress] = useState("");
  const [fhevmInitializing, setFhevmInitializing] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [filterVerified, setFilterVerified] = useState(false);
  const [stats, setStats] = useState({ total: 0, verified: 0, averageScore: 0 });

  const { status, initialize, isInitialized } = useFhevm();
  const { encrypt, isEncrypting } = useEncrypt();
  const { verifyDecryption, isDecrypting: fheIsDecrypting } = useDecrypt();

  useEffect(() => {
    const initFhevmAfterConnection = async () => {
      if (!isConnected) return;
      if (isInitialized || fhevmInitializing) return;
      try {
        setFhevmInitializing(true);
        await initialize();
      } catch (error) {
        console.error('FHEVM init error:', error);
        setTransactionStatus({ visible: true, status: "error", message: "FHEVM init failed" });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      } finally {
        setFhevmInitializing(false);
      }
    };
    initFhevmAfterConnection();
  }, [isConnected, isInitialized, initialize, fhevmInitializing]);

  useEffect(() => {
    const loadDataAndContract = async () => {
      try {
        await loadData();
        if (isConnected) {
          const contract = await getContractReadOnly();
          if (contract) setContractAddress(await contract.getAddress());
        }
      } catch (error) {
        console.error('Load error:', error);
      } finally {
        setLoading(false);
      }
    };
    loadDataAndContract();
  }, [isConnected]);

  const loadData = async () => {
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) {
        setTalentData([]);
        return;
      }
      const businessIds = await contract.getAllBusinessIds();
      const dataList: TalentData[] = [];
      for (const businessId of businessIds) {
        try {
          const data = await contract.getBusinessData(businessId);
          dataList.push({
            id: businessId,
            name: data.name,
            description: data.description,
            encryptedScore: businessId,
            publicValue1: Number(data.publicValue1) || 0,
            publicValue2: Number(data.publicValue2) || 0,
            timestamp: Number(data.timestamp),
            creator: data.creator,
            isVerified: data.isVerified,
            decryptedScore: Number(data.decryptedValue) || 0,
            verifiedScore: data.isVerified ? Number(data.decryptedValue) || 0 : undefined
          });
        } catch (e) {
          console.error('Data load error:', e);
        }
      }
      setTalentData(dataList);
      updateStats(dataList);
    } catch (e) {
      console.error('Blockchain load error:', e);
      setTransactionStatus({ visible: true, status: "error", message: "Blockchain load failed" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      setTalentData([]);
    } finally { 
      setIsRefreshing(false); 
    }
  };

  const updateStats = (data: TalentData[]) => {
    const total = data.length;
    const verified = data.filter(d => d.isVerified).length;
    const avgScore = data.length > 0 ? data.reduce((sum, d) => sum + d.publicValue1, 0) / data.length : 0;
    setStats({ total, verified, averageScore: avgScore });
  };

  const filteredData = talentData.filter(item => {
    const matchesSearch = item.name.toLowerCase().includes(searchTerm.toLowerCase()) || 
                          item.description.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesFilter = !filterVerified || item.isVerified;
    return matchesSearch && matchesFilter;
  });

  const handleCreateClick = () => {
    if (!isConnected) {
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet to create" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    if (!isInitialized || fhevmInitializing) {
      setTransactionStatus({ visible: true, status: "error", message: "FHEVM initializing" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    setShowCreateModal(true);
  };

  const createData = async () => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return; 
    }
    if (!isInitialized) {
      setTransactionStatus({ visible: true, status: "error", message: "FHEVM not initialized" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    setCreatingData(true);
    setTransactionStatus({ visible: true, status: "pending", message: "Creating with FHE..." });
    try {
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("No contract");
      const scoreValue = parseInt(newData.score) || 0;
      const businessId = `talent-${Date.now()}`;
      const encryptedResult = await encrypt(contractAddress, address, scoreValue);
      const tx = await contract.createBusinessData(
        businessId,
        newData.name,
        encryptedResult.encryptedData,
        encryptedResult.proof,
        0,
        0,
        newData.description
      );
      setTransactionStatus({ visible: true, status: "pending", message: "Waiting for transaction..." });
      await tx.wait();
      setTransactionStatus({ visible: true, status: "success", message: "Data created!" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
      await loadData();
      setShowCreateModal(false);
      setNewData({ name: "", description: "", score: "" });
    } catch (e: any) {
      const errorMessage = e.message?.includes("user rejected") 
        ? "Transaction rejected" 
        : "Creation failed: " + (e.message || "Unknown error");
      setTransactionStatus({ visible: true, status: "error", message: errorMessage });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { 
      setCreatingData(false); 
    }
  };

  const handleDecryptClick = async (businessId: string) => {
    if (!isConnected) {
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet to decrypt" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null;
    }
    if (!isInitialized) {
      setTransactionStatus({ visible: true, status: "error", message: "FHEVM not initialized" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null;
    }
    return await decryptData(businessId);
  };

  const decryptData = async (businessId: string): Promise<number | null> => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    }
    setIsDecrypting(true);
    try {
      const contractRead = await getContractReadOnly();
      if (!contractRead) return null;
      const data = await contractRead.getBusinessData(businessId);
      if (data.isVerified) {
        const storedValue = Number(data.decryptedValue) || 0;
        setTransactionStatus({ visible: true, status: "success", message: "Already verified" });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
        return storedValue;
      }
      const contractWrite = await getContractWithSigner();
      if (!contractWrite) return null;
      const encryptedValueHandle = await contractRead.getEncryptedValue(businessId);
      const result = await verifyDecryption(
        [encryptedValueHandle],
        contractAddress,
        (abiEncodedClearValues: string, decryptionProof: string) => 
          contractWrite.verifyDecryption(businessId, abiEncodedClearValues, decryptionProof)
      );
      setTransactionStatus({ visible: true, status: "pending", message: "Verifying..." });
      const clearValue = result.decryptionResult.clearValues[encryptedValueHandle];
      await loadData();
      setTransactionStatus({ visible: true, status: "success", message: "Decrypted!" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
      return Number(clearValue);
    } catch (e: any) { 
      if (e.message?.includes("already verified")) {
        setTransactionStatus({ visible: true, status: "success", message: "Already verified" });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
        await loadData();
        return null;
      }
      setTransactionStatus({ visible: true, status: "error", message: "Decryption failed" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    } finally { 
      setIsDecrypting(false); 
    }
  };

  const handleCheckAvailability = async () => {
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      const available = await contract.isAvailable();
      if (available) {
        setTransactionStatus({ visible: true, status: "success", message: "System available" });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
      }
    } catch (e) {
      console.error('Availability check error:', e);
    }
  };

  const renderChart = () => {
    const scores = talentData.map(d => d.publicValue1);
    const maxScore = Math.max(...scores, 10);
    return (
      <div className="chart-container">
        <div className="chart-title">Performance Distribution</div>
        <div className="chart-bars">
          {talentData.slice(0, 5).map((item, index) => (
            <div key={index} className="chart-bar-wrapper">
              <div className="chart-bar-label">{item.name.substring(0, 10)}</div>
              <div className="chart-bar-bg">
                <div 
                  className="chart-bar-fill" 
                  style={{ width: `${(item.publicValue1 / maxScore) * 100}%` }}
                ></div>
              </div>
              <div className="chart-bar-value">{item.publicValue1}</div>
            </div>
          ))}
        </div>
      </div>
    );
  };

  if (loading) return (
    <div className="loading-screen">
      <div className="metal-spinner"></div>
      <p>Loading Talent Verification...</p>
    </div>
  );

  return (
    <div className="app-container">
      <header className="app-header">
        <div className="logo">
          <h1>TalentMasterFhe</h1>
        </div>
        <div className="header-actions">
          <button 
            onClick={handleCheckAvailability} 
            className="availability-btn"
          >
            Check Availability
          </button>
          <button 
            onClick={handleCreateClick} 
            className={`create-btn ${!isConnected || !isInitialized ? 'disabled' : ''}`}
          >
            + Add Talent Data
          </button>
          <div className="wallet-connect-wrapper">
            <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/>
          </div>
        </div>
      </header>

      <div className="main-content">
        <div className="left-panel">
          <div className="panel metal-panel">
            <h3>Statistics</h3>
            <div className="stats-grid">
              <div className="stat-item">
                <div className="stat-label">Total Profiles</div>
                <div className="stat-value">{stats.total}</div>
              </div>
              <div className="stat-item">
                <div className="stat-label">Verified</div>
                <div className="stat-value">{stats.verified}</div>
              </div>
              <div className="stat-item">
                <div className="stat-label">Avg Score</div>
                <div className="stat-value">{stats.averageScore.toFixed(1)}</div>
              </div>
            </div>
          </div>
          <div className="panel metal-panel">
            <h3>FHE Process</h3>
            <div className="fhe-flow">
              <div className="flow-step">
                <div className="step-number">1</div>
                <div className="step-text">Encrypt Integer</div>
              </div>
              <div className="flow-arrow">→</div>
              <div className="flow-step">
                <div className="step-number">2</div>
                <div className="step-text">Store On-chain</div>
              </div>
              <div className="flow-arrow">→</div>
              <div className="flow-step">
                <div className="step-number">3</div>
                <div className="step-text">Decrypt & Verify</div>
              </div>
            </div>
          </div>
          <div className="panel metal-panel chart-panel">
            {renderChart()}
          </div>
        </div>
        <div className="right-panel">
          <div className="panel metal-panel">
            <div className="panel-header">
              <h3>Talent Profiles</h3>
              <div className="header-controls">
                <input 
                  type="text" 
                  placeholder="Search..." 
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="search-input"
                />
                <button 
                  className={`filter-btn ${filterVerified ? 'active' : ''}`}
                  onClick={() => setFilterVerified(!filterVerified)}
                >
                  {filterVerified ? 'Show All' : 'Verified Only'}
                </button>
                <button 
                  onClick={loadData} 
                  className="refresh-btn" 
                  disabled={isRefreshing}
                >
                  {isRefreshing ? "..." : "↻"}
                </button>
              </div>
            </div>
            <div className="data-list">
              {filteredData.length === 0 ? (
                <div className="no-data">
                  <p>No talent data found</p>
                  <button 
                    className={`create-btn ${!isConnected || !isInitialized ? 'disabled' : ''}`}
                    onClick={handleCreateClick}
                  >
                    Add First Profile
                  </button>
                </div>
              ) : filteredData.map((item, index) => (
                <div 
                  className={`data-item ${selectedData?.id === item.id ? "selected" : ""} ${item.isVerified ? "verified" : ""}`} 
                  key={index}
                  onClick={() => setSelectedData(item)}
                >
                  <div className="data-item-header">
                    <div className="data-name">{item.name}</div>
                    <div className={`data-status ${item.isVerified ? 'verified' : 'unverified'}`}>
                      {item.isVerified ? '✅ Verified' : '🔒 Encrypted'}
                    </div>
                  </div>
                  <div className="data-description">{item.description}</div>
                  <div className="data-meta">
                    <span>Score: {item.publicValue1}</span>
                    <span>Creator: {item.creator.substring(0, 6)}...{item.creator.substring(38)}</span>
                  </div>
                  {item.isVerified && item.verifiedScore !== undefined && (
                    <div className="data-verified-score">
                      Decrypted Score: {item.verifiedScore}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {showCreateModal && (
        <div className="modal-overlay">
          <div className="create-modal">
            <div className="modal-header">
              <h2>Add Talent Data</h2>
              <button onClick={() => setShowCreateModal(false)} className="close-modal">×</button>
            </div>
            <div className="modal-body">
              <div className="form-group">
                <label>Name *</label>
                <input 
                  type="text" 
                  value={newData.name} 
                  onChange={(e) => setNewData({...newData, name: e.target.value})} 
                  placeholder="Enter name..." 
                />
              </div>
              <div className="form-group">
                <label>Description *</label>
                <input 
                  type="text" 
                  value={newData.description} 
                  onChange={(e) => setNewData({...newData, description: e.target.value})} 
                  placeholder="Enter description..." 
                />
              </div>
              <div className="form-group">
                <label>Score (Integer) *</label>
                <input 
                  type="number" 
                  value={newData.score} 
                  onChange={(e) => setNewData({...newData, score: e.target.value.replace(/[^\d]/g, '')})} 
                  placeholder="Enter score..." 
                />
                <div className="input-note">FHE Encrypted Integer</div>
              </div>
            </div>
            <div className="modal-footer">
              <button onClick={() => setShowCreateModal(false)} className="cancel-btn">Cancel</button>
              <button 
                onClick={createData} 
                disabled={creatingData || isEncrypting || !newData.name || !newData.description || !newData.score} 
                className="submit-btn"
              >
                {creatingData || isEncrypting ? "Encrypting..." : "Create"}
              </button>
            </div>
          </div>
        </div>
      )}

      {selectedData && (
        <div className="modal-overlay">
          <div className="detail-modal">
            <div className="modal-header">
              <h2>Profile Details</h2>
              <button onClick={() => { setSelectedData(null); setDecryptedValue(null); }} className="close-modal">×</button>
            </div>
            <div className="modal-body">
              <div className="detail-info">
                <div className="info-row">
                  <span>Name:</span>
                  <strong>{selectedData.name}</strong>
                </div>
                <div className="info-row">
                  <span>Description:</span>
                  <strong>{selectedData.description}</strong>
                </div>
                <div className="info-row">
                  <span>Creator:</span>
                  <strong>{selectedData.creator}</strong>
                </div>
                <div className="info-row">
                  <span>Public Score:</span>
                  <strong>{selectedData.publicValue1}</strong>
                </div>
                <div className="info-row">
                  <span>Encrypted Score:</span>
                  <strong>{selectedData.isVerified ? `${selectedData.verifiedScore} (Verified)` : '🔒 FHE Encrypted'}</strong>
                </div>
              </div>
              <div className="decrypt-section">
                <h4>FHE Decryption</h4>
                <p>Score is encrypted with FHE. Decrypt to verify on-chain.</p>
                {!isConnected ? (
                  <button className="decrypt-btn disabled">Connect Wallet to Decrypt</button>
                ) : !isInitialized ? (
                  <button className="decrypt-btn disabled">Initializing FHEVM...</button>
                ) : (
                  <button 
                    className={`decrypt-btn ${selectedData.isVerified ? 'verified' : ''}`}
                    onClick={async () => {
                      if (selectedData.isVerified) return;
                      const value = await handleDecryptClick(selectedData.id);
                      if (value !== null) setDecryptedValue(value);
                    }}
                    disabled={isDecrypting || fheIsDecrypting}
                  >
                    {isDecrypting || fheIsDecrypting ? "Decrypting..." : 
                     selectedData.isVerified ? "✅ Verified" : 
                     "🔓 Decrypt & Verify"}
                  </button>
                )}
              </div>
            </div>
            <div className="modal-footer">
              <button onClick={() => { setSelectedData(null); setDecryptedValue(null); }} className="close-btn">Close</button>
            </div>
          </div>
        </div>
      )}

      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className={`transaction-content ${transactionStatus.status}`}>
            <div className="transaction-message">{transactionStatus.message}</div>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;